"use strict";
/* Nirala in-browser LLM engine (Transformers.js + ONNX).
   Model weights are public files fetched once from the Hugging Face CDN and
   cached by the browser; after that, chat runs fully offline on-device.
   No personal/brain data is ever sent anywhere. */
(function () {
  const CDN = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.2/dist/transformers.min.js";
  let generator = null;
  let loadedKey = null;
  let loading = null;
  let lib = null;

  async function hasWebGPU() {
    try {
      if (!navigator.gpu) return false;
      const adapter = await navigator.gpu.requestAdapter();
      return !!adapter;
    } catch (e) { return false; }
  }

  async function isCached(repo) {
    try {
      if (!("caches" in window)) return false;
      const names = await caches.keys();
      for (const name of names) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        if (keys.some(k => k.url.includes(repo) && k.url.includes(".onnx"))) return true;
      }
    } catch (e) { /* cache check is best-effort */ }
    return false;
  }

  async function clearCache() {
    generator = null; loadedKey = null;
    if (!("caches" in window)) return;
    const names = await caches.keys();
    for (const name of names) {
      if (/transformers|onnx/i.test(name)) await caches.delete(name);
    }
  }

  /* plan: {model:{repo,name}, device, dtype, sizeMB}
     onProgress({percent, loadedMB, totalMB, file, status}) */
  async function load(plan, onProgress) {
    const key = plan.model.repo + "|" + plan.device + "|" + plan.dtype;
    if (generator && loadedKey === key) return { already: true };
    if (loading) return loading;
    loading = (async () => {
      const files = new Map();
      const report = (status) => {
        let loaded = 0, total = 0;
        for (const f of files.values()) { loaded += f.loaded || 0; total += f.total || 0; }
        if (onProgress) onProgress({
          status: status || "downloading",
          loadedMB: Math.round(loaded / 1048576),
          totalMB: total ? Math.round(total / 1048576) : plan.sizeMB,
          percent: total ? Math.min(100, Math.round(loaded / total * 100)) : 0
        });
      };
      const mod = lib || (lib = await import(/* @vite-ignore */ CDN));
      mod.env.allowLocalModels = false;
      mod.env.useBrowserCache = true;
      generator = await mod.pipeline("text-generation", plan.model.repo, {
        dtype: plan.dtype,
        device: plan.device,
        progress_callback: (p) => {
          if (p && p.file) {
            const prev = files.get(p.file) || {};
            files.set(p.file, {
              loaded: p.loaded != null ? p.loaded : prev.loaded,
              total: p.total != null ? p.total : prev.total
            });
          }
          report(p && p.status);
        }
      });
      loadedKey = key;
      if (onProgress) onProgress({ status: "ready", percent: 100, loadedMB: plan.sizeMB, totalMB: plan.sizeMB });
      return { ok: true };
    })();
    try { return await loading; }
    finally { loading = null; }
  }

  function stripThink(t) {
    return t.replace(/<think>[\s\S]*?<\/think>/g, "")
            .replace(/<think>[\s\S]*$/, "")
            .replace(/^\s+/, "");
  }
  async function generate(messages, onToken) {
    if (!generator) throw new Error("Model not loaded yet.");
    let text = "";
    const streamer = onToken ? new lib.TextStreamer(
      generator.tokenizer,
      { skip_prompt: true, skip_special_tokens: true,
        callback_function: (chunk) => { text += chunk; onToken(stripThink(text)); } }
    ) : undefined;
    const out = await generator(messages, {
      max_new_tokens: 240,
      temperature: 0.75,
      top_p: 0.92,
      repetition_penalty: 1.12,
      do_sample: true,
      streamer
    });
    if (!text) {
      const gen = out && out[0] && out[0].generated_text;
      if (Array.isArray(gen)) text = (gen[gen.length - 1] || {}).content || "";
      else text = String(gen || "");
    }
    return stripThink(text).trim();
  }

  window.NiralaLLM = {
    hasWebGPU, isCached, clearCache, load, generate,
    isLoaded: () => !!generator,
    loadedKey: () => loadedKey
  };
})();
