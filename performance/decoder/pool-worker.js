// Decodes one part of a file at a time.
let core;
onmessage = async ({ data }) => {
  if (data.module) {
    core = await import(data.module);
    await core.default();
    postMessage({ ready: true });
    return;
  }
  const { index, bytes, drop } = data;
  const decoder = new core.Decoder();
  decoder.decode(new Uint8Array(bytes));
  decoder.finish();
  const all = decoder.take_samples();
  decoder.free();
  const samples = drop ? all.slice(drop) : all;
  postMessage({ index, samples }, [samples.buffer]);
};
