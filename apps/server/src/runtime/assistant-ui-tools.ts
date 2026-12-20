import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Scope = { principalId: string; sessionId: string; signal: AbortSignal; approvedDocumentOrigins?: readonly string[] };
type Name = "browse_document" | "use_virtual_computer";
const maxDocument = 512 * 1024;
const maxDraft = 4096;
const maxSessions = 64;
type DesktopState = { app: "notes" | "calculator"; notes: string; expression: string; result: string };
const drafts = new Map<string, { state: DesktopState; expires: number; timer: NodeJS.Timeout }>();
const active = new Map<string, AbortController>();

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid tool arguments");
  return value as Record<string, unknown>;
}
function only(value: Record<string, unknown>, keys: string[]) {
  if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) throw new Error("Invalid tool arguments");
}
function origins(grants: readonly string[] = []) {
  const result = new Set<string>();
  if (grants.length > 16) throw new Error("Too many document grants");
  for (const item of [...(process.env.LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS ?? "").split(",").map(s => s.trim()).filter(Boolean), ...grants]) {
    const url = new URL(item);
    if (url.protocol !== "https:" || url.origin !== item || url.port || url.username || url.password) throw new Error("Invalid document origin configuration");
    result.add(url.origin);
  }
  return result;
}
function approved(value: unknown, allowed: Set<string>): URL {
  if (typeof value !== "string" || value.length > 2048) throw new Error("Invalid document URL");
  const url = new URL(value);
  if (url.protocol !== "https:" || url.port || url.username || url.password || !allowed.has(url.origin)) throw new Error("Document origin not approved");
  url.hash = "";
  return url;
}
// Only globally routable IPv4 addresses are eligible. DNS is resolved once and
// the resulting address is pinned to the TLS connection (certificate check
// continues to use the original hostname). Reject mixed public/private answers.
function publicAddress(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a = 0, b = 0, c = 0] = parts;
  return a > 0 && a < 224 && a !== 10 && a !== 127 &&
    !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && (b === 168 || b === 0 || b === 88 && c === 99)) &&
    !(a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)) &&
    !(a === 203 && b === 0 && c === 113);
}
async function bounded<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  let onAbort!: () => void;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      onAbort = () => reject(new Error("Tool cancelled or timed out"));
      signal.addEventListener("abort", onAbort, { once: true });
    })]);
  } finally { signal.removeEventListener("abort", onAbort); }
}
async function fetchDocument(url: URL, allowed: Set<string>, signal: AbortSignal): Promise<{ url: string; html: string; plain: boolean }> {
  for (let redirects = 0; redirects <= 3; redirects++) {
    const addresses = await bounded(lookup(url.hostname, { family: 4, all: true }), signal);
    if (!addresses.length || addresses.some(entry => !publicAddress(entry.address))) throw new Error("Document address not approved");
    const address = addresses[0]!.address;
    const response = await new Promise<{ redirect: string } | { html: string; plain: boolean }>((resolve, reject) => {
      const req = request(url, {
        signal, agent: false, family: 4, rejectUnauthorized: true,
        lookup: (_hostname, _options, callback) => callback(null, address, 4),
        headers: { Accept: "text/html, text/plain", "Accept-Encoding": "identity", "User-Agent": "LifestreamDocumentReader/1.0" },
      }, res => {
        const status = res.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.destroy(); resolve({ redirect: res.headers.location }); return;
        }
        const type = String(res.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase();
        if (status !== 200 || (type !== "text/html" && type !== "text/plain") ||
            (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity")) {
          res.destroy(); reject(new Error("Document response not supported")); return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxDocument) { res.destroy(); reject(new Error("Document too large")); }
          else chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => resolve({ html: Buffer.concat(chunks).toString("utf8"), plain: type === "text/plain" }));
      });
      req.on("error", reject);
      req.end();
    });
    if ("redirect" in response) {
      url = approved(new URL(response.redirect, url).href, allowed);
    } else return { url: url.href, ...response };
  }
  throw new Error("Document redirect limit exceeded");
}

// No host home, display, credentials, sockets, or arbitrary process environment.
// All children are in a new PID/network namespace; the PID 1 supervisor exits
// on cancellation (and the namespace's processes are terminated by Linux).
const sandbox = [
  "--unshare-all", "--die-with-parent", "--new-session", "--clearenv", "--cap-drop", "ALL",
  "--ro-bind", "/usr", "/usr", "--ro-bind", "/bin", "/bin", "--ro-bind", "/lib", "/lib", "--ro-bind", "/lib64", "/lib64",
  "--ro-bind-try", "/etc/fonts", "/etc/fonts",
  "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--dir", "/home",
  "--setenv", "HOME", "/home", "--setenv", "PATH", "/usr/bin:/bin",
  "--setenv", "LANG", "C.UTF-8", "--chdir", "/tmp",
];
async function isolated(args: string[], input: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn("/usr/bin/bwrap", [...sandbox, ...args], { stdio: ["pipe", "pipe", "ignore"], signal });
    const chunks: Buffer[] = [];
    let size = 0;
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) { child.kill("SIGKILL"); reject(new Error("UI output too large")); }
      else chunks.push(chunk);
    });
    child.stdin.on("error", () => { /* exit handler reports failure */ });
    child.on("error", reject);
    child.on("close", code => {
      if (code !== 0 || signal.aborted) reject(new Error("Isolated UI unavailable or cancelled"));
      else resolve(Buffer.concat(chunks).toString("utf8"));
    });
    child.stdin.end(input);
  });
}

// Chromium loads only our local viewer. The fetched HTML is encoded data, parsed
// into an inert detached DOM; no fetched markup is inserted into the live page.
// CSP denies all resources and network isolation holds independently of CSP.
export async function renderAssistantDocument(document: { url: string; html: string; plain: boolean }, signal: AbortSignal) {
  const folder = await mkdtemp(join(tmpdir(), "lifestream-doc-"));
  try {
    const payload = Buffer.from(JSON.stringify(document)).toString("base64");
    const viewer = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-reader'; base-uri 'none'; form-action 'none'"><body><main id="document"></main><pre id="result" hidden></pre><script nonce="reader">
const source=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob("${payload}"),c=>c.charCodeAt(0))));
const doc=new DOMParser().parseFromString(source.html,"text/html");
for(const node of doc.querySelectorAll("script,style,template,noscript,iframe,object,embed,svg,math,head"))node.remove();
const links=[];
if(!source.plain)for(const a of doc.querySelectorAll("a[href]")){if(links.length>=40)break;try{const url=new URL(a.getAttribute("href"),source.url).href;if(url.length<=2048)links.push({label:a.textContent.trim().slice(0,160),url});}catch{}}
const target=document.querySelector("#document");
const safeTags=new Set(["article","section","div","p","h1","h2","h3","h4","h5","h6","ul","ol","li","dl","dt","dd","pre","code","blockquote","strong","em","b","i","br","table","thead","tbody","tr","td","th","span"]);
function append(parent,node,depth){if(depth>100)return;if(node.nodeType===3){parent.appendChild(document.createTextNode(node.nodeValue));return;}if(node.nodeType!==1)return;const element=safeTags.has(node.localName)?document.createElement(node.localName):document.createElement("span");parent.appendChild(element);for(const child of node.childNodes)append(element,child,depth+1);}
if(source.plain){const pre=document.createElement("pre");pre.textContent=source.html;target.appendChild(pre);}else for(const node of doc.body.childNodes)append(target,node,0);
const text=target.innerText.replace(/\\s+/g," ").trim().slice(0,16000);
const result={url:source.url,text,links};
const bytes=new TextEncoder().encode(JSON.stringify(result));let binary="";for(const byte of bytes)binary+=String.fromCharCode(byte);document.querySelector("#result").textContent=btoa(binary);
</script>`;
    await writeFile(join(folder, "viewer.html"), viewer, { mode: 0o600 });
    const output = await isolated([
      "--ro-bind", join(folder, "viewer.html"), "/viewer.html",
      "/usr/lib/chromium/chromium", "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
      "--disable-background-networking", "--no-first-run", "--user-data-dir=/tmp/chrome", "--dump-dom", "file:///viewer.html",
    ], "", signal);
    const encoded = /<pre id="result" hidden="">([A-Za-z0-9+/=]+)<\/pre>/.exec(output)?.[1];
    if (!encoded) throw new Error("Document rendering unavailable");
    return JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) as { url: string; text: string; links: { label: string; url: string }[] };
  } finally { await rm(folder, { recursive: true, force: true }); }
}

const desktopGui = `
import json, os, subprocess, sys, time, re
from decimal import Decimal, localcontext, DecimalException
import tkinter as tk

# Closed arithmetic grammar: decimal numbers, + - * /, unary signs,
# parentheses. No Python evaluation, names, exponentiation or functions.
def calculate(source):
    if len(source)>128 or re.search(r"[^0-9.+*/() -]",source):
        raise ValueError("Invalid arithmetic")
    tokens=re.findall(r"[0-9]+(?:[.][0-9]*)?|[.][0-9]+|[+*/()-]",source)
    if "".join(tokens)!=source.replace(" ",""):
        raise ValueError("Invalid arithmetic")
    index=0
    def take():
        nonlocal index
        token=tokens[index] if index<len(tokens) else None
        index+=1
        return token
    def peek():
        return tokens[index] if index<len(tokens) else None
    def atom():
        token=take()
        if token in ("+","-"):
            value=atom()
            return value if token=="+" else -value
        if token=="(":
            value=expression()
            if take()!=")": raise ValueError("Invalid arithmetic")
            return value
        if token is None or not re.fullmatch(r"[0-9]+(?:[.][0-9]*)?|[.][0-9]+",token):
            raise ValueError("Invalid arithmetic")
        return Decimal(token)
    def product():
        value=atom()
        while peek() in ("*","/"):
            op=take()
            other=atom()
            value=value*other if op=="*" else value/other
        return value
    def expression():
        value=product()
        while peek() in ("+","-"):
            op=take()
            other=product()
            value=value+other if op=="+" else value-other
        return value
    with localcontext() as ctx:
        ctx.prec=28
        result=expression()
        if index!=len(tokens) or not result.is_finite(): raise ValueError("Invalid arithmetic")
        return str(result)

data=json.load(sys.stdin)
state=data["previous"]
action=data["action"]
display=subprocess.Popen(["/usr/bin/Xvfb",":19","-screen","0","800x600x24","-nolisten","tcp"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
    os.environ["DISPLAY"]=":19"
    root=None
    for attempt in range(50):
        try:
            root=tk.Tk()
            break
        except tk.TclError:
            time.sleep(.05)
    if root is None: raise RuntimeError("Xvfb unavailable")
    root.title("Lifestream offline desktop")
    navigation=tk.Frame(root)
    navigation.pack(fill="x")
    body=tk.Frame(root)
    body.pack(fill="both",expand=True)
    app=state["app"]
    controls={}
    labels={}
    def show(next_app):
        global app, editor, result_label
        app=next_app
        for child in body.winfo_children(): child.destroy()
        controls.clear()
        labels.clear()
        if app=="notes":
            tk.Label(body,text="Notes").pack()
            editor=tk.Text(body,wrap="word")
            editor.pack(fill="both",expand=True)
            editor.insert("1.0",state["notes"])
            clear=tk.Button(body,text="Clear notes",command=lambda: editor.delete("1.0","end"))
            clear.pack()
            controls.update({"notes.editor":editor,"notes.clear":clear})
            labels.update({"notes.editor":"Notes editor","notes.clear":clear.cget("text")})
        else:
            tk.Label(body,text="Calculator").pack()
            editor=tk.Entry(body)
            editor.pack(fill="x")
            editor.insert(0,state["expression"])
            result_label=tk.Label(body,text=state["result"])
            result_label.pack()
            def equals():
                try: result_label.config(text=calculate(editor.get()))
                except (DecimalException,ValueError): result_label.config(text="Invalid arithmetic")
            def clear():
                editor.delete(0,"end")
                result_label.config(text="")
            equal_button=tk.Button(body,text="Equals",command=equals)
            clear_button=tk.Button(body,text="Clear",command=clear)
            equal_button.pack()
            clear_button.pack()
            controls.update({"calculator.expression":editor,"calculator.equals":equal_button,"calculator.clear":clear_button})
            labels.update({"calculator.expression":"Arithmetic expression","calculator.equals":equal_button.cget("text"),"calculator.clear":clear_button.cget("text")})
        editor.focus_set()
    launch={}
    for candidate in ("notes","calculator"):
        button=tk.Button(navigation,text=candidate.title(),command=lambda x=candidate:show(x))
        button.pack(side="left")
        launch[candidate]=button
    show(app)
    root.update()
    if action=="open":
        launch[data["app"]].invoke()
    elif action=="click":
        target=controls.get(data["target"])
        if target is None: raise ValueError("Control not visible")
        if target==editor: target.focus_set()
        else: target.invoke()
    elif action=="type":
        text=data["text"]
        if app=="notes": editor.insert("end-1c",text)
        else:
            editor.insert("end",text)
            result_label.config(text="")
    root.update()
    state["app"]=app
    if app=="notes":
        state["notes"]=editor.get("1.0","end-1c")
        text=state["notes"]
    else:
        state["expression"]=editor.get()
        state["result"]=result_label.cget("text")
        text=state["expression"]
    visible={"app":app,"apps":["notes","calculator"],"text":text,"controls":[{"id":k,"label":v} for k,v in labels.items()]}
    if app=="calculator": visible["result"]=state["result"]
    print(json.dumps({"state":state,"visible":visible}))
    root.destroy()
finally:
    display.terminate()
    display.wait(timeout=2)
`;
function key(scope: Scope) {
  if (!scope.principalId || !scope.sessionId || scope.principalId.length > 256 || scope.sessionId.length > 256) throw new Error("Invalid tool scope");
  return JSON.stringify([scope.principalId, scope.sessionId]);
}
export function clearAssistantUiScope(scope: Scope): void {
  const id = key(scope);
  active.get(id)?.abort();
  const draft = drafts.get(id);
  if (draft) clearTimeout(draft.timer);
  drafts.delete(id);
}
export async function runAssistantUiTool(name: Name, args: unknown, scope: Scope): Promise<string> {
  if (process.platform !== "linux") throw new Error("Isolated assistant UI requires Linux");
  const id = key(scope);
  const controller = new AbortController();
  const signal = AbortSignal.any([scope.signal, controller.signal, AbortSignal.timeout(30_000)]);
  signal.throwIfAborted();
  if (active.has(id) || active.size >= 4) throw new Error("Assistant UI busy");
  active.set(id, controller);
  try {
    const arg = object(args);
    if (name === "browse_document") {
      only(arg, ["url"]);
      const allowed = origins(scope.approvedDocumentOrigins);
      const document = await fetchDocument(approved(arg.url, allowed), allowed, signal);
      const result = await renderAssistantDocument(document, signal);
      result.links = result.links.filter(link => {
        try { approved(link.url, allowed); return true; } catch { return false; }
      });
      return JSON.stringify(result);
    }
    if (name !== "use_virtual_computer") throw new Error("Unknown assistant UI tool");
    if (arg.action === "observe") only(arg, ["action"]);
    else if (arg.action === "open") {
      only(arg, ["action", "app"]);
      if (arg.app !== "notes" && arg.app !== "calculator") throw new Error("Invalid desktop app");
    } else if (arg.action === "click") {
      only(arg, ["action", "target"]);
      if (typeof arg.target !== "string") throw new Error("Invalid desktop control");
    } else if (arg.action === "type") {
      only(arg, ["action", "text"]);
      if (typeof arg.text !== "string" || Buffer.byteLength(arg.text) > maxDraft || arg.text.includes("\0") || Buffer.from(arg.text).toString("utf8") !== arg.text) throw new Error("Invalid desktop text");
    } else throw new Error("Invalid desktop action");
    const now = Date.now();
    for (const [entry, state] of drafts) if (state.expires <= now) { clearTimeout(state.timer); drafts.delete(entry); }
    if (!drafts.has(id) && drafts.size >= maxSessions) throw new Error("Desktop capacity reached");
    const state = drafts.get(id)?.state ?? { app: "notes", notes: "", expression: "", result: "" };
    const permitted = state.app === "notes" ? ["notes.editor", "notes.clear"] : ["calculator.expression", "calculator.equals", "calculator.clear"];
    if (arg.action === "click" && !permitted.includes(arg.target as string)) throw new Error("Control not visible");
    if (arg.action === "type") {
      const text = arg.text as string;
      if (state.app === "notes" && Buffer.byteLength(state.notes + text) > maxDraft) throw new Error("Notes capacity reached");
      if (state.app === "calculator" && (!/^[0-9.+*/() -]*$/.test(text) || state.expression.length + text.length > 128)) throw new Error("Invalid arithmetic input");
    }
    const output = await isolated(["/usr/bin/python3", "-I", "-c", desktopGui], JSON.stringify({ previous: state, ...arg }), signal);
    signal.throwIfAborted();
    const result = JSON.parse(output) as { state: DesktopState; visible: unknown };
    if (typeof result.state.notes !== "string" || Buffer.byteLength(result.state.notes) > maxDraft ||
        typeof result.state.expression !== "string" || result.state.expression.length > 128 ||
        typeof result.state.result !== "string" || result.state.result.length > 256 ||
        !["notes", "calculator"].includes(result.state.app)) throw new Error("Invalid desktop response");
    const previous = drafts.get(id);
    if (!previous && drafts.size >= maxSessions) throw new Error("Desktop capacity reached");
    if (previous) clearTimeout(previous.timer);
    const expires = Date.now() + 30 * 60_000;
    const timer = setTimeout(() => { if (drafts.get(id)?.timer === timer) drafts.delete(id); }, 30 * 60_000).unref();
    drafts.set(id, { state: result.state, expires, timer });
    return JSON.stringify(result.visible);
  } finally { active.delete(id); }
}
