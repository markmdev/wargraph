import worker from "../../worker/index.js";
export { TeamSpace } from "../../worker/index.js";

export default {
  async fetch(request, env, ctx) {
    const response = await worker.fetch(request, env, ctx);
    const marked = new Response(response.body, response);
    marked.headers.set("X-Test-Worker", "invoked");
    return marked;
  },
};
