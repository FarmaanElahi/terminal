import { mountPackageWorkspaceDemo } from "./ui/package-workspace-demo.js";

const demo = mountPackageWorkspaceDemo(document.getElementById("app"));
window.__workspaceDemo = demo;
