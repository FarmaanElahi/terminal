// Wrangler `[[rules]] type = "Text"` makes `*.txt` imports resolve to
// the file's contents as a string. Declare the module shape so the
// TypeScript build is happy.
declare module "*.txt" {
  const content: string;
  export default content;
}
