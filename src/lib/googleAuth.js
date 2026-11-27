
export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
].join(" ");

const OAUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

export const CONSENT_SUMMARY =
  "One consent covers all of it: your mail on the Mail screen (read, tag, archive, move to Trash, and send what you press Send on), reading invoices, saving drafts for you to review, the retail outreach you press Send on, answering calendar invites, your calendar on Mail › Calendar (appointments you make, Meet links, the OS's Events as all-day events, and the calendars you subscribe to), and the Drive tab. TenPlus never sends on its own — anything Claude writes is a draft — and never deletes mail permanently.";

export function googleConsentUrl({ clientId, account, origin }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${origin}/auth/callback`,
    response_type: "code",
    scope: GOOGLE_SCOPES,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: account,
  });
  return `${OAUTH_URL}?${params}`;
}

export function openGoogleConsent({ clientId, account, onClosed }) {
  const popup = window.open(
    googleConsentUrl({ clientId, account, origin: window.location.origin }),
    "tenplus-google-oauth", "width=520,height=640",
  );
  const timer = setInterval(() => {
    if (!popup || popup.closed) { clearInterval(timer); onClosed?.(); }
  }, 700);
  return popup;
}
