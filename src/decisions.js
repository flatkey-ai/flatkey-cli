export const JEV_MODEL = "typesafe/jev-1.13";

export function isJev(model) {
  return [JEV_MODEL, "jev-1.13", "jev-1.13.0"].includes(String(model ?? "").trim().toLowerCase());
}

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === "string" && Boolean(value.trim());
}

function parsed(value, flag) {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`Invalid JSON for --${flag}.`);
  }
}

function validateQuestion(name, question) {
  const { type, instructions, criteria } = question ?? {};
  if (!nonEmpty(name) || !nonEmpty(instructions)) {
    throw new Error("Each Jev question needs a name and non-empty instructions.");
  }
  const error = (detail) => new Error(`Invalid Jev question "${name}". ${detail}`);
  if (type === "noul") {
    if (criteria !== undefined && (!record(criteria) || !nonEmpty(criteria.true) || !nonEmpty(criteria.false))) {
      throw error("Use true and false descriptions for noul criteria.");
    }
  } else if (type === "choice") {
    if (!record(criteria) || !Object.keys(criteria).length
      || !Object.entries(criteria).every(([key, value]) => nonEmpty(key) && (value === null || nonEmpty(value)))) {
      throw error("Use a choice criteria object with labels mapped to descriptions or null.");
    }
  } else if (type === "score") {
    if (!Array.isArray(criteria) || criteria.length < 2 || criteria.length > 10 || !criteria.every(nonEmpty)) {
      throw error("Use an ordered list of 2 to 10 score descriptions.");
    }
  } else {
    throw error("Use type noul, choice or score.");
  }
}

export function decisionBody(options) {
  if (options.max_tokens !== undefined || options.maxTokens !== undefined) {
    throw new Error("Jev does not use --max-tokens.");
  }
  if ((options.prompt === undefined) === (options.questions === undefined)) {
    throw new Error("For Jev, supply either --prompt for a yes/no question or --questions for named questions.");
  }
  const questions = options.questions === undefined
    ? { answer: { type: "noul", instructions: options.prompt } }
    : parsed(options.questions, "questions");
  if (!record(questions) || !Object.keys(questions).length) throw new Error("Use a non-empty JSON object for --questions.");
  for (const [name, question] of Object.entries(questions)) validateQuestion(name, question);
  let state = options.state === undefined ? {} : options.state;
  if (typeof state === "string" && ["{", "[", '"'].includes(state.trimStart()[0])) state = parsed(state, "state");
  if (!nonEmpty(state) && !record(state) && !Array.isArray(state)) {
    throw new Error("Supply text, a JSON object or a JSON list for --state.");
  }
  return { model: JEV_MODEL, state, questions };
}

export function decisionAnswers(response, questions) {
  const answers = response?.answers;
  for (const [name, { type }] of Object.entries(questions)) {
    const answer = answers?.[name];
    if (!record(answer) || answer.type !== type
      || (type === "choice" ? !nonEmpty(answer.choice) : !Number.isFinite(answer[type]))) {
      throw Object.assign(new Error(`Jev returned no valid ${type} answer for "${name}".`), { code: "invalid_decision_response" });
    }
  }
  return answers;
}
