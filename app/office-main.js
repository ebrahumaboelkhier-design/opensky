// Only this entry opts in. Do not let a command-line flag select another profile.
const { app } = require("electron");
const { configure } = require("./office-identity");
configure(app, process.argv.includes("--r10-test"));
require("./main");
