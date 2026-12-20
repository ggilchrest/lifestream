import {createAuthorityBroker} from './authority-broker.js';
// Stable URL, name and credentials across compatible releases. Never create a
// per-release/per-owner second worker to evade capacity or protocol failure.
const broker=createAuthorityBroker({fetch:globalThis.fetch.bind(globalThis),EventSource:globalThis.EventSource,
 setTimeout:globalThis.setTimeout.bind(globalThis),clearTimeout:globalThis.clearTimeout.bind(globalThis)});
globalThis.onconnect=event=>{for(const port of event.ports)broker.attach(port);};
