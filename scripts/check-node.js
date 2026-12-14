// Runs before `npm start` and `npm test`. The server uses Node's built-in SQLite module,
// which needs Node.js 22.13 or newer, so stop early with a clear message on older versions.
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`\nClient CRM needs Node.js 22.13 or newer, and this computer has ${process.version}.`);
  console.error("Install the current LTS version from https://nodejs.org, then run the command again.\n");
  process.exit(1);
}
