/** No native compute implementation is shipped. Reject stale explicit opt-in rather than silently running a different mode. */
export function assertPortableComputeConfiguration(mode = process.env.LIFESTREAM_NATIVE_COMPUTE): void {
  if (mode && mode !== "control") throw Error("native compute selection unavailable");
}
