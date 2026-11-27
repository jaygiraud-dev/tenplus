
const { toMime, putDraft, messageArgs } = require("./gmail-mime");

async function sendMail({ gmail, from, msg, draftId }) {
  const mime = toMime({ ...msg, body: msg.text, from });
  if (draftId) {
    await putDraft(gmail, { draftId, mime, threadId: msg.threadId });
    const { data } = await gmail.users.drafts.send({ userId: "me", requestBody: { id: draftId } });
    return { id: data.id, threadId: data.threadId };
  }
  const { message, media } = messageArgs(mime, msg.threadId);
  const { data } = await gmail.users.messages.send({ userId: "me", requestBody: message, ...(media ? { media } : {}) });
  return { id: data.id, threadId: data.threadId };
}

module.exports = { sendMail };
