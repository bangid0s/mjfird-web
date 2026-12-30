import { initBotId } from "botid/client/core";

// Invisible bot check. Every path here needs a matching checkBotId() on the
// server, and every checkBotId() route must be listed here or it blocks everyone.
initBotId({ protect: [{ path: "/api/inquiries", method: "POST" }] });
