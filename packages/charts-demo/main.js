import { mountApp } from "./ui/ui.js";
import { createPineScripting } from "./scripting.js";

mountApp(document.getElementById("app"), {
  scripting: createPineScripting(),
});
