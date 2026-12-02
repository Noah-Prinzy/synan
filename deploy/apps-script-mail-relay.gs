/**
 * Synan HTTPS Mail Relay for Google Apps Script (https://script.google.com).
 *
 * Sends transactional Synan emails via MailApp.sendEmail over HTTPS port 443 with Gmail's
 * SPF/DKIM reputation (100 recipients/day free on @gmail.com, zero custom domain required).
 *
 * Setup (2 minutes):
 *   1. Open https://script.google.com -> New project -> paste this file.
 *   2. Set Project Settings -> Script Properties -> add property `SYNAN_MAIL_SECRET`
 *      (or paste the generated secret into FALLBACK_SECRET below).
 *   3. Click Deploy -> New deployment -> Web app:
 *        - Execute as: Me
 *        - Who has access: Anyone
 *   4. Authorize Gmail send permission and copy the resulting `https://script.google.com/macros/s/.../exec` URL
 *      into `MAIL_WEBHOOK_URL` with `MAIL_TRANSPORT=webhook` in `deploy/.env.prod`.
 */
const FALLBACK_SECRET = "";

function expectedSecret_() {
  return PropertiesService.getScriptProperties().getProperty("SYNAN_MAIL_SECRET") || FALLBACK_SECRET;
}

function constantTimeEquals_(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !b.length) return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : "";
    const data = JSON.parse(raw);
    if (!constantTimeEquals_(String(data.secret || ""), expectedSecret_())) {
      return jsonOut_({ ok: false, code: "unauthorized" });
    }
    const to = String(data.to || "").trim();
    const subject = String(data.subject || "").trim();
    const body = String(data.text || "");
    const name = String(data.fromName || "Synan").trim() || "Synan";
    if (!to || !subject || !body) {
      return jsonOut_({ ok: false, code: "invalid_payload" });
    }
    MailApp.sendEmail({ to: to, subject: subject, body: body, name: name });
    return jsonOut_({ ok: true });
  } catch (err) {
    return jsonOut_({ ok: false, code: "send_failed" });
  }
}
