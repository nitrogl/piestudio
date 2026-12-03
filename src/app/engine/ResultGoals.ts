/**
 * Finds the goal of the model that each result of ProVerif is about.
 *
 * ProVerif writes the goal of a result in its own way (not attacker(s[]),
 * attacker_p1, renamed variables) and verifies the goals in its own order:
 * the real-or-random secrets first, then the lemmas, the queries, and the
 * queries with public variables last. A result and a goal agree when they
 * are of the same kind, with the same facts, events and functions in the
 * same order; the first goal in the order of ProVerif that agrees is that
 * of the result.
 *
 * @author Roberto Metere
 * @license GPL-2.0-or-later
 */
class ResultGoals {
  /**
   * Finds the goals of the results of a file.
   *
   * @param {Analysis} analysis The analysis of the file that ProVerif
   *   verified.
   * @param {Array<Object>} results Its results, as OutputParser reads them.
   * @return {Array<Object|null>} The goal of each result: {decl, index},
   *   {biprocess} or {processes}; null when none agrees.
   */
  static match(analysis: Analysis, results: any[]): any[] {
    const goals = ResultGoals.goals(analysis);
    const used = new Set();
    return results.map(result => {
      const key = ResultGoals.keyOfText(result.goal, analysis);
      const goal = goals.find(item => item.key === key && !used.has(item)) || goals.find(item => item.key === key && item.key === "equivalence");
      if (!goal) {
        return null;
      }
      used.add(goal);
      return goal;
    });
  }

  /**
   * Lists the goals of a file in the order in which ProVerif verifies them.
   *
   * @param {Analysis} analysis The analysis of the file.
   * @return {Array<Object>} The goals, each with its key.
   */
  static goals(analysis: Analysis): any[] {
    const program = analysis.program;
    const randoms = [];
    const lemmas = [];
    const queries = [];
    const published = [];
    (program ? program.decls : []).forEach(decl => {
      switch (decl.kind) {
        case "QueryDecl":
          decl.queries.forEach((q, index) => {
            const goal = { decl: decl, index: index, key: ResultGoals.keyOfQuery(q, analysis) };
            if (q.kind === "SecretQuery" && ResultGoals.realOrRandom(q)) {
              randoms.push(goal);
            } else if (q.publicVars && q.publicVars.length) {
              published.push(goal);
            } else {
              queries.push(goal);
            }
          });
          break;

        case "LemmaDecl":
          if (decl.keyword === "lemma") {
            decl.lemmas.forEach((l, index) => lemmas.push({ decl: decl, index: index, key: "query:" + ResultGoals.heads(l.term, analysis).join(",") }));
          }
          break;

        case "NonInterfDecl":
          queries.push({ decl: decl, index: 0, key: "noninterf:" + decl.items.map(item => item.name.name).join(",") });
          break;

        case "WeakSecretDecl":
          queries.push({ decl: decl, index: 0, key: "weaksecret:" + decl.name.name });
          break;

        default:
          break;
      }
    });
    const equivalences = [];
    if (analysis.check && analysis.check.hasChoice) {
      equivalences.push({ biprocess: true, key: "equivalence" });
    }
    if (program && program.equivalence) {
      equivalences.push({ processes: program.equivalence, key: "equivalence" });
    }
    return randoms.concat(lemmas, queries, published, equivalences);
  }

  /**
   * Gives the key of a goal as ProVerif writes it in a result.
   *
   * @param {string} text The goal.
   * @param {Analysis} analysis The analysis of the file.
   * @return {string} The key.
   */
  static keyOfText(text: string, analysis: Analysis): string {
    const goal = String(text || "").trim().replace(/^Query /, "").replace(/ encoded as equivalence$/, "");
    if (/^(Observational equivalence|Diff-equivalence)\b/.test(goal)) {
      return "equivalence";
    }
    let m = /^Non-interference (.*)$/.exec(goal);
    if (m) {
      return "noninterf:" + ResultGoals.split(m[1]).map(item => item.trim().split(/[\s[(]/)[0]).join(",");
    }
    m = /^Weak secret ([^\s[]+)/.exec(goal);
    if (m) {
      return "weaksecret:" + m[1];
    }
    m = /^secret ([^\s[]+)(.*)$/.exec(goal);
    if (m) {
      return "secret:" + m[1] + (/\[real_or_random\]/.test(m[2]) ? ":ror" : "");
    }
    const heads = [];
    const re = /(inj-event(?:_\d+)?|[A-Za-z][\w']*)\(/g;
    const query = goal.replace(/ public_vars .*$/, "");
    let found = re.exec(query);
    while (found !== null) {
      if (!ResultGoals.converter(found[1], analysis)) {
        heads.push(ResultGoals.canonical(found[1]));
      }
      found = re.exec(query);
    }
    return "query:" + heads.join(",");
  }

  /**
   * Gives the key of a query of the model.
   *
   * @param {Object} q The query: RealQuery, SecretQuery or PutBegin.
   * @param {Analysis} analysis The analysis of the file.
   * @return {string} The key.
   */
  static keyOfQuery(q: any, analysis: Analysis): string {
    switch (q.kind) {
      case "SecretQuery":
        return "secret:" + q.name.name + (ResultGoals.realOrRandom(q) ? ":ror" : "");

      case "RealQuery":
        return "query:" + ResultGoals.heads(q.term, analysis).join(",");

      default:
        return "putbegin";
    }
  }

  /**
   * Lists the facts, events and functions of a goal, in their order.
   *
   * @param {Object} term The goal.
   * @param {Analysis} analysis The analysis of the file.
   * @return {Array<string>} Their names.
   */
  static heads(term: any, analysis: Analysis): string[] {
    const nodes = [];
    ResultGoals.collect(term, nodes, new Set());
    nodes.sort((a, b) => a.start - b.start);
    const heads = [];
    nodes.forEach(node => {
      switch (node.kind) {
        case "GEvent":
          heads.push(node.injective ? "inj-event" : "event");
          break;

        case "GTable":
          heads.push("table");
          break;

        default:
          if (node.args.length && !ResultGoals.converter(node.fn.name, analysis)) {
            heads.push(ResultGoals.canonical(node.fn.name));
          }
          break;
      }
    });
    return heads;
  }

  /**
   * Gathers the applications, the events and the tables of a goal.
   *
   * @param {*} node A node, or a list of nodes.
   * @param {Array<Object>} out The nodes found.
   * @param {Set<Object>} seen The nodes visited.
   */
  static collect(node: any, out: any[], seen: Set<any>) {
    if (!node || typeof node !== "object" || seen.has(node)) {
      return;
    }
    seen.add(node);
    if (Array.isArray(node)) {
      node.forEach(item => ResultGoals.collect(item, out, seen));
      return;
    }
    if (node.kind === "App" || node.kind === "GEvent" || node.kind === "GTable") {
      out.push(node);
    }
    Object.keys(node).forEach(key => ResultGoals.collect(node[key], out, seen));
  }

  /**
   * Gives the name that a fact has in the results of every phase and type:
   * attacker_p1 is attacker.
   *
   * @param {string} name The name.
   * @return {string} The name for the key.
   */
  static canonical(name: string): string {
    if (/^inj-event_\d+$/.test(name)) {
      return "inj-event";
    }
    const m = /^(attacker|mess|table)(_|$)/.exec(name);
    return m ? m[1] : name;
  }

  /**
   * Tells whether a function is a type converter, that ProVerif leaves out
   * when it ignores the types.
   *
   * @param {string} name The function.
   * @param {Analysis} analysis The analysis of the file.
   * @return {boolean} True for a type converter.
   */
  static converter(name: string, analysis: Analysis): boolean {
    const symbol = analysis.global(name);
    return !!(symbol && symbol.typeConverter);
  }

  /**
   * Tells whether a secret is verified as real-or-random.
   *
   * @param {Object} q The SecretQuery.
   * @return {boolean} True for real-or-random.
   */
  static realOrRandom(q: any): boolean {
    const options = (q.options || []).map(o => o.name && o.name.name);
    return options.includes("real_or_random") || options.includes("pv_real_or_random");
  }

  /**
   * Splits a list at its commas outside parentheses.
   *
   * @param {string} text The list.
   * @return {Array<string>} The items.
   */
  static split(text: string): string[] {
    const items = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === "(" || ch === "[") {
        depth++;
      } else if (ch === ")" || ch === "]") {
        depth--;
      } else if (ch === "," && depth === 0) {
        items.push(text.slice(start, i));
        start = i + 1;
      }
    }
    items.push(text.slice(start));
    return items;
  }
}
// ----------------------------------------------------------------
