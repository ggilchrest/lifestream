import type { InferenceProvider, InferenceRequest, InferenceChunk, ProviderCallContext } from "./port.js";
export class FixtureInferenceProvider implements InferenceProvider {
  sharedBackgroundPriority() { return {preemptionBoundMs:0,slotReleaseBoundMs:0}; }
  async tokenize(input:InferenceRequest|string,_context:ProviderCallContext){return {count:Math.ceil((typeof input==='string'?input:input.sections.map(s=>s.content).join(' ')).split(/\s+/u).length*1.5),identity:'fixture-deterministic-tokenizer'};}
  async *generate(request: InferenceRequest, context: ProviderCallContext): AsyncIterable<InferenceChunk> {
    if (context.signal.aborted || request.executionMode === "replay") return;
    if (request.scope.sessionId.startsWith("discovery-analysis:")) {
      let refs: string[] = [];
      try {
        const memory = JSON.parse(request.sections.find(section => section.kind === "preparedMemory")?.content ?? "{}");
        refs = Array.isArray(memory?.evidence) ? memory.evidence.map((item: { ref?: unknown }) => item?.ref).filter((ref: unknown): ref is string => typeof ref === "string" && ref.length > 0) : [];
      } catch { /* The analysis boundary performs the authoritative validation. */ }
      const support = refs[0] ?? "evidence:fixture";
      const alternate = refs[1] ?? support;
      yield { kind: "text", text: JSON.stringify({
        explanations: [
          { summary: "The supplied evidence may reflect a stated preference.", traitRefs: [], supportEvidenceRefs: [support], counterEvidenceRefs: [], boundary: "Tentative interpretation of this evidence only." },
          { summary: "The supplied evidence may reflect a bounded context rather than a stable preference.", traitRefs: [], supportEvidenceRefs: [alternate], counterEvidenceRefs: [], boundary: "This alternative remains tentative and does not establish a durable preference." }
        ],
        unknownAlternative: "The reason may be unrelated to the supplied evidence.",
        uncertainty: "The fixture preserves uncertainty and does not establish a personal motive."
      }) };
      yield { kind: "done" };
      return;
    }
    const text=`Fixture response: ${request.sections.at(-1)?.content ?? ""}`;
    const spoken=request.sections.some(s=>s.kind==='policy'&&s.sourceRef==='policy:spoken-v1');
    if(spoken){
      yield {kind:"text",text:JSON.stringify({version:"voice-response/1"})+"\n"};
      const words=text.split(/\s+/u),parts:string[]=[];let part="";
      if(words.some(word=>word.length>600)){
        yield {kind:"text",text:JSON.stringify({channel:"speech",text:"The fixture response is available in the conversation text."})+"\n"};
        for(let offset=0;offset<text.length;offset+=600)yield {kind:"text",text:JSON.stringify({channel:"display",text:text.slice(offset,offset+600)})+"\n"};
      }else{
        for(const word of words){if(part.length+word.length+1>600){parts.push(part);part=word;}else part+=(part?" ":"")+word;}
        if(part)parts.push(part);
        for(const value of parts)yield {kind:"text",text:JSON.stringify({channel:"speech",text:value})+"\n"};
      }
    }else yield {kind:"text",text};
    yield { kind: "done" };
  }
}
