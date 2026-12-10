/* Prefer the official local bundle, then official CDNs, then the built-in REST/Auth transport. */
(function () {
  if (window.supabase && typeof window.supabase.createClient === 'function') {
    window.REP_SUPABASE_READY = Promise.resolve(window.supabase);
    return;
  }
  const sources = [
    'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js',
    'https://unpkg.com/@supabase/supabase-js@2.45.4/dist/umd/supabase.js'
  ];
  window.REP_SUPABASE_READY = new Promise((resolve) => {
    let index = 0;
    const useFallback = () => {
      if (window.supabase?.createClient) return resolve(window.supabase);
      const script = document.createElement('script');
      script.src = './supabase-rest-fallback.js';
      script.onload = () => resolve(window.supabase || null);
      script.onerror = () => resolve(null);
      document.head.appendChild(script);
    };
    const next = () => {
      if (window.supabase?.createClient) return resolve(window.supabase);
      if (index >= sources.length) return useFallback();
      const script = document.createElement('script');
      script.src = sources[index++];
      script.crossOrigin = 'anonymous';
      script.onload = () => window.supabase?.createClient ? resolve(window.supabase) : next();
      script.onerror = next;
      document.head.appendChild(script);
    };
    next();
  });
})();
