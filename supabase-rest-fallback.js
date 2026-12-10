/*
 * ROAD CALCULATOR PRO — Supabase Auth + PostgREST + Edge Functions browser transport.
 * This is a lightweight REST-compatible adapter for the exact API surface used by app.js.
 * It is NOT the official supabase-js package. The official bundle/CDN is preferred by the loader.
 */
(function (global) {
  'use strict';
  if (global.supabase && typeof global.supabase.createClient === 'function') return;

  function createClient(projectUrl, publishableKey, options = {}) {
    const base = String(projectUrl || '').replace(/\/$/, '');
    const key = String(publishableKey || '');
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base) || !key) {
      throw new Error('إعدادات Supabase غير صحيحة.');
    }

    const projectRef = base.split('//')[1].split('.')[0];
    const storageKey = options.auth?.storageKey || `sb-${projectRef}-auth-token`;
    const listeners = new Set();
    let session = null;
    let refreshTimer = null;
    let refreshInFlight = false;

    const now = () => Math.floor(Date.now() / 1000);
    const readSession = () => {
      try {
        const stored = JSON.parse(global.localStorage.getItem(storageKey) || 'null');
        return stored?.currentSession || stored?.session || stored || null;
      } catch (_) { return null; }
    };
    const emit = (event) => listeners.forEach((fn) => {
      try { fn(event, session); } catch (error) { setTimeout(() => { throw error; }, 0); }
    });
    const saveSession = (next) => {
      session = next || null;
      try {
        if (session) {
          if (!session.expires_at && session.expires_in) session.expires_at = now() + Number(session.expires_in);
          global.localStorage.setItem(storageKey, JSON.stringify({ currentSession: session, expiresAt: session.expires_at || 0 }));
        } else global.localStorage.removeItem(storageKey);
      } catch (_) { /* Private browsing/storage restrictions must not crash auth. */ }
      scheduleRefresh();
    };
    const headersFor = (token, extra = {}) => ({
      apikey: key,
      Authorization: `Bearer ${token || session?.access_token || key}`,
      'Content-Type': 'application/json',
      ...extra
    });

    async function request(path, init = {}, token) {
      let response;
      try {
        response = await global.fetch(base + path, {
          ...init,
          headers: headersFor(token, init.headers || {}),
          cache: 'no-store'
        });
      } catch (cause) {
        const error = new Error('تعذر الوصول إلى Supabase. تحقق من الإنترنت أو إعدادات DNS ثم حاول مجدداً.');
        error.cause = cause;
        error.networkError = true;
        throw error;
      }
      const raw = await response.text();
      let body = null;
      try { body = raw ? JSON.parse(raw) : null; } catch (_) { body = raw ? { message: raw } : null; }
      if (!response.ok) {
        const error = new Error(body?.msg || body?.message || body?.error_description || body?.error || `HTTP ${response.status}`);
        error.status = response.status;
        error.code = body?.code;
        error.details = body?.details;
        throw error;
      }
      return body;
    }

    function scheduleRefresh() {
      global.clearTimeout(refreshTimer);
      if (!options.auth?.autoRefreshToken || !session?.refresh_token) return;
      const expiresAt = Number(session.expires_at || (now() + Number(session.expires_in || 3600)));
      const waitMs = Math.max(15000, (expiresAt - now() - 60) * 1000);
      refreshTimer = global.setTimeout(refreshSession, waitMs);
    }

    async function refreshSession() {
      if (refreshInFlight || !session?.refresh_token) return;
      refreshInFlight = true;
      try {
        const refreshed = await request('/auth/v1/token?grant_type=refresh_token', {
          method: 'POST', body: JSON.stringify({ refresh_token: session.refresh_token })
        }, key);
        saveSession({ ...refreshed, user: refreshed.user || session?.user });
        emit('TOKEN_REFRESHED');
      } catch (error) {
        // Keep a valid-looking local session during temporary network outages.
        if (error.networkError || error.status >= 500) {
          refreshTimer = global.setTimeout(refreshSession, 60000);
        } else {
          saveSession(null);
          emit('SIGNED_OUT');
        }
      } finally { refreshInFlight = false; }
    }

    session = readSession();
    scheduleRefresh();

    const auth = {
      async getSession() {
        session = session || readSession();
        return { data: { session }, error: null };
      },
      onAuthStateChange(callback) {
        listeners.add(callback);
        Promise.resolve().then(() => { if (listeners.has(callback)) callback('INITIAL_SESSION', session); });
        return { data: { subscription: { unsubscribe() { listeners.delete(callback); } } } };
      },
      async signInWithOtp({ email, options: otpOptions = {} } = {}) {
        try {
          if (!email) throw new Error('أدخل البريد الإلكتروني.');
          await request('/auth/v1/otp', {
            method: 'POST',
            body: JSON.stringify({
              email: String(email).trim(),
              create_user: otpOptions.shouldCreateUser !== false,
              data: otpOptions.data
            })
          }, key);
          return { data: {}, error: null };
        } catch (error) { return { data: {}, error }; }
      },
      async verifyOtp({ email, token, type = 'email' } = {}) {
        try {
          const result = await request('/auth/v1/verify', {
            method: 'POST',
            body: JSON.stringify({ email: String(email || '').trim(), token: String(token || '').trim(), type })
          }, key);
          saveSession(result);
          emit('SIGNED_IN');
          return { data: { user: result.user || null, session: result }, error: null };
        } catch (error) { return { data: { user: null, session: null }, error }; }
      },
      async signOut() {
        try {
          if (session?.access_token) await request('/auth/v1/logout', { method: 'POST' });
          saveSession(null);
          emit('SIGNED_OUT');
          return { error: null };
        } catch (error) { return { error }; }
      }
    };

    function from(table) {
      if (!/^[a-zA-Z0-9_]+$/.test(String(table))) throw new Error('اسم جدول غير صالح.');
      let method = 'GET';
      const params = new URLSearchParams();
      let body;
      let prefer = '';
      const builder = {
        select(columns = '*') { params.set('select', columns); if (method === 'GET') prefer = 'return=representation'; return builder; },
        eq(column, value) { params.append(column, `eq.${String(value)}`); return builder; },
        upsert(row, config = {}) {
          method = 'POST'; body = row;
          if (config.onConflict) params.set('on_conflict', config.onConflict);
          prefer = 'resolution=merge-duplicates,return=minimal';
          return builder;
        },
        maybeSingle() { return execute(true); },
        then(resolve, reject) { return execute(false).then(resolve, reject); }
      };
      async function execute(single) {
        try {
          const headers = { Prefer: prefer };
          if (method === 'GET') headers.Accept = single ? 'application/vnd.pgrst.object+json' : 'application/json';
          const query = params.toString();
          const result = await request(`/rest/v1/${encodeURIComponent(table)}${query ? `?${query}` : ''}`, {
            method, headers, body: body === undefined ? undefined : JSON.stringify(body)
          });
          return { data: result, error: null };
        } catch (error) {
          if (single && error.status === 406) return { data: null, error: null };
          return { data: null, error };
        }
      }
      return builder;
    }

    const functions = {
      async invoke(name, { body: payload } = {}) {
        try {
          if (!/^[a-zA-Z0-9_-]+$/.test(String(name))) throw new Error('اسم وظيفة غير صالح.');
          const data = await request(`/functions/v1/${encodeURIComponent(name)}`, {
            method: 'POST', body: JSON.stringify(payload || {})
          });
          return { data, error: null };
        } catch (error) { return { data: null, error }; }
      }
    };

    return { auth, from, functions };
  }

  global.supabase = { createClient, __repFallback: true };
})(window);
