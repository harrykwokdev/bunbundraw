import { eq } from "drizzle-orm";
import { buildIdeaGenPrompt } from "@researchflow/prompts";
import { getDb, nodes, connections } from "@researchflow/db";
import {
  defineNode,
  type CreatedChildNode,
  type CreatedChildConnection,
  type NodeContext,
} from "../contracts";
import { collectStream, getInputs } from "../helpers";
import { parseLLMOutput } from "../output-parser";

const SPACING_X = 220;
const START_Y_OFFSET = 200;

async function createIdeaChildNodes(
  parentId: string,
  workflowId: string,
  parentX: number,
  parentY: number,
  ideas: unknown[],
): Promise<{
  childNodes: CreatedChildNode[];
  childConns: CreatedChildConnection[];
}> {
  const db = await getDb();

  const existing = await db
    .select()
    .from(nodes)
    .where(eq(nodes.workflowId, workflowId));

  const childNodes = existing
    .filter((n) => n.type === "text-input" && n.config)
    .filter((n) => {
      try {
        const cfg = JSON.parse(n.config || "{}");
        return cfg._parentId === parentId;
      } catch {
        return false;
      }
    });

  if (childNodes.length > 0) {
    for (const cn of childNodes) {
      const idx = (JSON.parse(cn.config || "{}")._ideaIndex ?? -1) as number;
      if (idx >= 0 && idx < ideas.length) {
        const idea = ideas[idx];
        const text =
          typeof idea === "object" && idea !== null
            ? (idea as Record<string, unknown>).title +
              "\n\n" +
              (idea as Record<string, unknown>).description
            : String(idea);
        await db
          .update(nodes)
          .set({
            inputData: JSON.stringify(text),
            outputData: JSON.stringify(text),
            status: "done",
          })
          .where(eq(nodes.id, cn.id));
      }
    }
    return { childNodes: [], childConns: [] };
  }

  const createdNodes: CreatedChildNode[] = [];
  const createdConns: CreatedChildConnection[] = [];

  for (let i = 0; i < ideas.length; i++) {
    const idea = ideas[i];
    const text =
      typeof idea === "object" && idea !== null
        ? (idea as Record<string, unknown>).title +
          "\n\n" +
          (idea as Record<string, unknown>).description
        : String(idea);

    const childId = `${parentId}-idea-${i}`;
    const cfg = { _parentId: parentId, _ideaIndex: i };
    const cfgJson = JSON.stringify(cfg);
    const inputJson = JSON.stringify(text);
    const outputJson = JSON.stringify(text);

    await db.insert(nodes).values({
      id: childId,
      workflowId,
      type: "text-input",
      positionX: parentX + i * SPACING_X,
      positionY: parentY + START_Y_OFFSET,
      config: cfgJson,
      inputData: inputJson,
      outputData: outputJson,
      status: "done",
    });

    const connId = `${parentId}-to-${childId}`;
    await db.insert(connections).values({
      id: connId,
      workflowId,
      sourceNodeId: parentId,
      sourcePort: "out",
      targetNodeId: childId,
      targetPort: "in",
    });

    createdNodes.push({
      id: childId,
      type: "text-input",
      positionX: parentX + i * SPACING_X,
      positionY: parentY + START_Y_OFFSET,
      config: cfgJson,
      inputData: inputJson,
      outputData: outputJson,
      status: "done",
    });
    createdConns.push({
      id: connId,
      workflowId,
      sourceNodeId: parentId,
      sourcePort: "out",
      targetNodeId: childId,
      targetPort: "in",
    });
  }
  return { childNodes: createdNodes, childConns: createdConns };
}

async function runMultiSlot(ctx: NodeContext): Promise<string> {
  const config = ctx.config;
  const inputs = getInputs(ctx);
  const slots = config.ideaSlots ?? [];
  const allIdeas: unknown[] = [];

  for (let si = 0; si < slots.length; si++) {
    const slot = slots[si];
    const slotLlm = ctx.slotLlmSettings?.[si] ?? ctx.llm;
    if (!slotLlm?.apiKey) {
      throw new Error(
        `Idea #${si + 1} 未选择模型，请在右侧面板为每个 Idea 配置模型`,
      );
    }
    await ctx.emitStatus("running", {
      errorMessage: null,
      config: JSON.stringify({
        ...config,
        _currentSlot: `${si + 1}/${slots.length}`,
      }),
    });
    const slotMessages = buildIdeaGenPrompt(
      inputs,
      [slot],
      config.focus,
      ctx.customPrompts?.["idea-gen"],
    );
    const slotResult = await collectStream(slotMessages, ctx, slotLlm);
    const parsed = parseLLMOutput(slotResult);
    if (Array.isArray(parsed)) {
      allIdeas.push(...parsed);
    } else {
      allIdeas.push(parsed ?? slotResult);
    }
  }
  return JSON.stringify(allIdeas);
}

async function runSingle(ctx: NodeContext): Promise<string> {
  if (!ctx.llm?.apiKey) {
    throw new Error("未配置 API Key，请在设置中配置模型 API Key");
  }
  const inputs = getInputs(ctx);
  const messages = buildIdeaGenPrompt(
    inputs,
    undefined,
    ctx.config.focus,
    ctx.customPrompts?.["idea-gen"],
  );
  return collectStream(messages, ctx, ctx.llm);
}

export const ideaGenNode = defineNode({
  type: "idea-gen",
  category: "function",
  // requiresLLM: true means at least ctx.llm OR ctx.slotLlmSettings must be valid.
  // We don't pre-check here because validation differs per slot — checked in runMultiSlot.
  requiresLLM: true,
  async execute(ctx) {
    const hasSlots =
      (ctx.config.ideaSlots?.length ?? 0) > 0;

    const result = hasSlots ? await runMultiSlot(ctx) : await runSingle(ctx);

    let ideas: unknown[] = [];
    try {
      const parsed = JSON.parse(result);
      if (Array.isArray(parsed)) ideas = parsed;
    } catch {}

    if (ideas.length === 0) {
      return { output: result };
    }

    const { childNodes, childConns } = await createIdeaChildNodes(
      ctx.node.id,
      ctx.node.workflowId,
      ctx.node.positionX,
      ctx.node.positionY,
      ideas,
    );

    return {
      output: result,
      createdChildNodes: childNodes,
      createdChildConnections: childConns,
    };
  },
});
