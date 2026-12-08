import { createDemo, createHandler } from "../src/demo-server.js";

const demo = createDemo({ env: process.env });

export default createHandler(demo);
