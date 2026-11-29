// Only fixed event labels, generated request IDs and numeric driver codes belong
// in request error logs. Error messages/stacks/objects may contain private input.
export function logFailure(req, event, error) {
  console.error(event, { requestId: req.id,
    ...(Number.isSafeInteger(error?.code) ? { code: error.code } : {}) });
}

export function sendServerFailure(req, res, event, error, message) {
  logFailure(req, event, error);
  res.status(500).json({ success: false, message, requestId: req.id });
}
