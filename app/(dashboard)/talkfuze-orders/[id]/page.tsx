// Same detail page as /web-orders/[id] — it reads its own pathname to tell
// the two apart (see basePath/pageLabel there), so this route just reuses
// it unchanged rather than hand-copying a 1700-line file.
export { default } from "../../web-orders/[id]/page";
