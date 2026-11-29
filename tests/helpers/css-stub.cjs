// Lets tsx-run tests import components that import global CSS (Next handles that in the app build).
require("module")._extensions[".css"] = () => {};
