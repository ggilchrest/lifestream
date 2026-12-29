import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type TLSSocket } from "node:tls";
import type { ImapCredential } from "../../src/email/providers/index.ts";

export type FixtureMail = { uid: number; internalDate: string; source: Buffer; flags: string[] };

export function syntheticMail(uid: number, internalDate: string, text: string): FixtureMail {
  return { uid, internalDate, flags: [], source: Buffer.from(
    "From: Northfield Workshop <dispatch@example.test>\r\nSubject: Delivery window\r\n" +
    "MIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n" + text + "\r\n"
  ) };
}

export async function startSyntheticImap(messages: FixtureMail[], hostname = "mail.example.test") {
  const directory = mkdtempSync(join(tmpdir(), "ls-imap-"));
  let ca: string;
  let key: Buffer;
  let cert: Buffer;
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "2",
      "-subj", "/CN=" + hostname, "-addext", "subjectAltName=DNS:" + hostname,
      "-keyout", join(directory, "key.pem"), "-out", join(directory, "cert.pem")], { stdio: "ignore" });
    key = readFileSync(join(directory, "key.pem"));
    cert = readFileSync(join(directory, "cert.pem"));
    ca = cert.toString();
  } finally {
    rmSync(directory, { recursive: true });
  }
  const sockets = new Set<TLSSocket>();
  const commands: string[] = [];
  const state = {
    generation: 100, password: "synthetic-password", interruptFetch: false,
    uidNext: Math.max(0, ...messages.map(message => message.uid)) + 1,
    replaceSource(uid:number,source:Buffer) {
      const item=messages.find(message=>message.uid===uid);
      if(!item)throw Error('Fixture message missing');
      item.source=Buffer.from(source);
    },
    append(message: FixtureMail) {
      if (message.uid < state.uidNext) throw new Error("Fixture UIDs must increase");
      messages.push(message);
      state.uidNext = message.uid + 1;
    }
  };

  const capabilities = "IMAP4rev1";
  const server = createServer({ key, cert, minVersion: "TLSv1.2" }, socket => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    socket.setEncoding("utf8");
    socket.write("* OK [CAPABILITY " + capabilities + "] Synthetic IMAP\r\n");
    let pending = "";
    let authorized = false;
    let examined = false;
    socket.on("data", (chunk: string) => {
      pending += chunk;
      for (;;) {
        const end = pending.indexOf("\r\n");
        if (end < 0) return;
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        const parts = /^(\S+) (UID (?:SEARCH|FETCH)|[A-Z]+)(?: (.*))?$/i.exec(line);
        if (!parts) {
          socket.destroy();
          return;
        }
        const [, tag, verb, rest = ""] = parts;
        const command = verb!.toUpperCase();
        const respond = (code = "OK", status = "Done") => socket.write(tag + " " + code + " " + status + "\r\n");
        commands.push(command === "UID FETCH" ? command + " " + rest : command);
        if (command === "CAPABILITY") {
          socket.write("* CAPABILITY " + capabilities + "\r\n");
          respond();
        } else if (command === "LOGIN") {
          authorized = rest.split(/\s+/).map(value => value.replace(/^"|"$/g, "")).join(" ") ===
            "owner@example.test " + state.password;
          if (authorized) respond();
          else respond("NO", "[AUTHENTICATIONFAILED] Synthetic refusal");
        } else if (authorized && command === "LIST") {
          socket.write('* LIST () "/" "INBOX"\r\n');
          respond();
        } else if (authorized && command === "EXAMINE" && /^"?INBOX"?$/i.test(rest)) {
          examined = true;
          socket.write("* FLAGS (\\Seen \\Answered)\r\n* " + messages.length + " EXISTS\r\n* 0 RECENT\r\n" +
            "* OK [UIDVALIDITY " + state.generation + "] Generation\r\n" +
            "* OK [UIDNEXT " + state.uidNext + "] Next\r\n");
          respond("OK", "[READ-ONLY] Examined");
        } else if (examined && command === "UID SEARCH") {
          const range = /(?:^|\s)UID (\d+):(\d+)(?:\s|$)/i.exec(rest);
          if (!range) {
            respond("BAD", "Expected bounded UID search");
            continue;
          }
          const ids = messages.filter(message => message.uid >= Number(range[1]) && message.uid <= Number(range[2]));
          socket.write("* SEARCH" + ids.map(message => " " + message.uid).join("") + "\r\n");
          respond();
        } else if (examined && command === "UID FETCH") {
          const fetch = /^(\d+) \((.*)\)$/i.exec(rest);
          if (!fetch || (/BODY\[/i.test(rest))) {
            respond("BAD", "Unsafe FETCH");
            continue;
          }
          if (state.interruptFetch) {
            state.interruptFetch = false;
            socket.destroy();
            return;
          }
          const index = messages.findIndex(message => message.uid === Number(fetch[1]));
          const mail = messages[index];
          if (mail) {
            const query = fetch[2]!.toUpperCase();
            let fields = "UID " + mail.uid;
            if (query.includes("RFC822.SIZE")) fields += " RFC822.SIZE " + mail.source.length;
            if (query.includes("INTERNALDATE")) fields += ' INTERNALDATE "' + mail.internalDate + '"';
            if (query.includes("FLAGS")) fields += " FLAGS (" + mail.flags.join(" ") + ")";
            const peek = /BODY\.PEEK\[\]<0\.(\d+)>/.exec(query);
            if (peek) {
              const bytes = mail.source.subarray(0, Number(peek[1]));
              socket.write("* " + (index + 1) + " FETCH (" + fields + " BODY[]<0> {" + bytes.length + "}\r\n");
              socket.write(bytes);
              socket.write(")\r\n");
            } else {
              if (query.includes("BODY")) {
                respond("BAD", "Expected bounded PEEK");
                continue;
              }
              socket.write("* " + (index + 1) + " FETCH (" + fields + ")\r\n");
            }
          }
          respond();
        } else if (command === "LOGOUT") {
          socket.write("* BYE\r\n");
          respond();
          socket.end();
        } else {
          respond("BAD", "Command refused");
        }
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const binding = server.address();
  if (!binding || typeof binding === "string") throw new Error("Fixture failed to bind");
  const credential: ImapCredential = { provider: "imap", address: "owner@example.test", host: hostname,
    port: binding.port, password: state.password };
  return {
    credential, fixtureImap: { host: hostname, port: binding.port, ca }, state, commands,
    flags: () => messages.map(message => ({ uid: message.uid, flags: [...message.flags] })),
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  };
}
