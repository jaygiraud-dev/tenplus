import { supabase } from "./supabase";

export async function authFetch(url, init = {}) {
  let { data: { session } } = await supabase.auth.getSession();

  if (!session?.access_token) {
    const { data } = await supabase.auth.refreshSession();
    session = data?.session ?? null;
  }

  const callerHeaders = init.headers || {};
  const hasContentType = Object.keys(callerHeaders).some(k => k.toLowerCase() === "content-type");

  return fetch(url, {
    ...init,
    headers: {
      ...(hasContentType ? {} : { "Content-Type": "application/json" }),
      ...callerHeaders,
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
    },
  });
}
