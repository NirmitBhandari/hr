export const provider = () => process.env.AI_PROVIDER === "nvidia" ? "nvidia" : "openai";
export const aiEnabled = () => process.env.RAG_AI_ENABLED === "true" &&
  !!(provider() === "nvidia" ? process.env.NVIDIA_API_KEY : process.env.OPENAI_API_KEY);
const nvidiaBase = "https://integrate.api.nvidia.com/v1";
export const embeddingKey = () => provider() === "nvidia" ?
  "nvidia:" + (process.env.NVIDIA_EMBED_MODEL || "nvidia/nemotron-3.5-embed-1b") : "text-embedding-3-small";

async function post(url: string, key: string | undefined, body: unknown) {
  if (!aiEnabled() || !key) throw new Error("AI provider is not configured.");
  const response = await fetch(url, { method: "POST", headers: {
    Authorization: "Bearer " + key, "Content-Type": "application/json",
  }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`${provider()} API request failed (${response.status}). Check the key and model access.`);
  const text = await response.text();
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object") throw new Error();
    return data;
  } catch { throw new Error(`${provider()} returned an empty or invalid response. Try again.`); }
}
export async function embeddings(texts: string[], kind: "passage" | "query") {
  if (!texts.length) return [];
  const data = provider() === "nvidia" ?
    await post(nvidiaBase + "/embeddings", process.env.NVIDIA_API_KEY, {
      model: embeddingKey().slice("nvidia:".length), input: texts, input_type: kind, encoding_format: "float",
    }) : await post("https://api.openai.com/v1/embeddings", process.env.OPENAI_API_KEY, {
      model: "text-embedding-3-small", input: texts,
    });
  const vectors = (data.data || []).sort((a: any, b: any) => a.index - b.index).map((v: any) => v.embedding as number[]);
  if (vectors.length !== texts.length || vectors.some((v: unknown) => !Array.isArray(v) || !v.length || !v.every(Number.isFinite)))
    throw new Error("Invalid embedding response.");
  return vectors as number[][];
}
export async function generate(instructions: string, input: string, schema?: { name: string; schema: unknown }) {
  if (provider() === "nvidia") {
    const system = instructions + (schema ? "\nReturn only a JSON object matching this schema: " + JSON.stringify(schema.schema) : "");
    const data = await post(nvidiaBase + "/chat/completions", process.env.NVIDIA_API_KEY, {
      model: process.env.NVIDIA_CHAT_MODEL || "nvidia/nemotron-3-ultra-550b-a55b",
      messages: [{ role: "system", content: system }, { role: "user", content: input }],
      temperature: 0.1, max_tokens: 8192, chat_template_kwargs: { enable_thinking: false },
    });
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) throw new Error("NVIDIA returned no answer.");
    return content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  }
  const data = await post("https://api.openai.com/v1/responses", process.env.OPENAI_API_KEY, {
    model: process.env.RAG_CHAT_MODEL || "gpt-4.1-mini", instructions, input,
    ...(schema ? { text: { format: { type: "json_schema", name: schema.name, strict: true, schema: schema.schema } } } : {}),
  });
  return (data.output || []).flatMap((o: any) => o.content || []).filter((c: any) => c.type === "output_text")
    .map((c: any) => c.text).join("\n");
}
