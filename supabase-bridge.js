import { createClient } from '@supabase/supabase-js';

// Bundled locally (no CDN) so cloud sign-in works inside the Android app and offline caching.
window.supabase = { createClient };
