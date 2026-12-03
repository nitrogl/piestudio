/**
 * Writes the security goals of ProVerif in LaTeX for the Design mode. A
 * query, a lemma, an axiom, a restriction or a "not" is a property of every
 * trace t of the process: what the attacker knows in t, the messages, the
 * events and the rows of tables of t. Noninterf, weaksecret, the
 * real-or-random secrecy, a biprocess and "equivalence P Q" are
 * observational equivalences. The conventions of the group Security goals
 * give the notation.
 *
 * As the traces of a process are closed under prefixes, "e in t" says that
 * e happens before the end of t: the facts of a correspondence are written
 * in t, and only its injective events, the events with a step (@i) and the
 * nested correspondences have their steps in t.
 *
 * @author Roberto Metere
 * @license GPL-2.0-or-later
 */
class GoalWriter {
  /**
   * The level of a fact, "M \in K", as an operand of the connectives.
   *
   * @type {number}
   */
  static FACT_LEVEL = 5;

  /**
   * The names of the steps that a goal does not name.
   *
   * TODO: this is to double-check, but it seems like that
   *
   * @type {Array<string>}
   */
  static STEPS = ["i", "j", "k", "l", "m", "n"];

  /**
   * Where a long formula may go on the next line: after a quantifier and
   * after the comma of a variable.
   *
   * @type {string}
   */
  static BREAK = "\\allowbreak ";

  writer: LatexWriter;
  conv: Conventions;
  taken: Set<string>;

  /**
   * @param {LatexWriter} writer The writer of the terms, with the
   *   conventions.
   */
  constructor(writer: LatexWriter) {
    this.writer = writer;
    this.conv = writer.conv;
    this.taken = new Set();
  }

  /**
   * Writes a security goal.
   *
   * @param {Object} d The declaration: query, lemma, axiom, restriction,
   *   not, noninterf or weaksecret.
   * @return {string|null} The LaTeX, or null when a part has no formula.
   */
  declaration(d: any): string | null {
    const parts = this.parts(d);
    return parts.length && parts.every(part => part !== null) ? parts.join(" \\\\ ") : null;
  }

  /**
   * Writes the goals of a declaration, one each: the queries of a query,
   * the lemmas of a lemma, or the goal of the declaration.
   *
   * @param {Object} d The declaration.
   * @return {Array<string|null>} The LaTeX of each, or null.
   */
  parts(d: any): Array<string | null> {
    this.taken = new Set((d.vars || []).map(v => v.name.name));
    GoalWriter.names(d, this.taken);
    switch (d.kind) {
      case "QueryDecl":
        return d.queries.map(q => this.query(q, d.vars));

      case "LemmaDecl":
        return d.lemmas.map(l => (l.ror ? null : this.property(l.term, d.vars, l.publicVars)));

      case "NotDecl":
        return [this.property(d.term, d.vars, [])];

      case "NonInterfDecl":
        return [this.noninterf(d.items)];

      case "WeakSecretDecl":
        return [this.weakSecret(d.name.name)];

      default:
        return [];
    }
  }

  /**
   * Writes the goal of a result of ProVerif.
   *
   * @param {Object} goal The goal, as ResultGoals finds it.
   * @return {string|null} The LaTeX, or null.
   */
  goal(goal: any): string | null {
    if (goal.processes) {
      return this.equivalence(goal.processes);
    }
    if (goal.biprocess) {
      return this.biprocess();
    }
    const part = this.parts(goal.decl)[goal.index];
    return part === undefined ? null : part;
  }

  /**
   * Writes one query of a query declaration.
   *
   * @param {Object} q The query: RealQuery, SecretQuery or PutBegin.
   * @param {Array<Object>} vars The variables of the declaration.
   * @return {string|null} The LaTeX, or null.
   */
  query(q: any, vars: any[]): string | null {
    switch (q.kind) {
      case "RealQuery":
        return this.property(q.term, vars, q.publicVars);

      case "SecretQuery":
        return this.secret(q);

      default:
        return null;
    }
  }

  /**
   * Writes a property of every trace: a correspondence, or a fact that never
   * happens.
   *
   * @param {Object} term The formula of the goal.
   * @param {Array<Object>} vars The variables of the declaration.
   * @param {Array<Object>} publicVars The variables that the attacker reads.
   * @return {string|null} The LaTeX, or null.
   */
  property(term: any, vars: any[], publicVars: any[]): string | null {
    const correspondence = term.kind === "BinOp" && term.op === "==>" && !(term.right.kind === "Ident" && term.right.name === "false");
    const body = correspondence ? this.correspondence(term, vars) : this.never(term.kind === "BinOp" && term.op === "==>" ? term.left : term, vars);
    return body === null ? null : LatexWriter.fill(this.conv.get("traces"), { 1: GoalWriter.under(body) }) + this.publicVars(publicVars);
  }

  /**
   * Writes that a fact, or a conjunction of facts, never happens.
   *
   * @param {Object} term The fact.
   * @param {Array<Object>} vars The variables of the declaration.
   * @return {string|null} The LaTeX, or null.
   */
  never(term: any, vars: any[]): string | null {
    const fact = this.fact(term, { hypothesis: false }, true);
    let body = fact ? fact.tex : null;
    if (!fact) {
      const formula = this.formula(term, { hypothesis: false });
      body = formula ? this.conv.get("not") + "\\left(" + formula.tex + "\\right)" : null;
    }
    return body === null ? null : this.forall(this.used(vars, [term]), body);
  }

  /**
   * Writes a correspondence F ==> H: the variables of F for all, those of H
   * alone exist, and an injective event of F maps to its own events of H.
   *
   * @param {Object} term The correspondence.
   * @param {Array<Object>} vars The variables of the declaration.
   * @return {string|null} The LaTeX, or null.
   */
  correspondence(term: any, vars: any[]): string | null {
    const W = LatexWriter;
    const c = this.conv;
    const injective = this.injectiveEvent(term.left);
    const named = injective && injective.at ? injective.at.name : null;
    const step = injective ? (named ? this.writer.ident(named, "var") : this.fresh()) : null;
    const left = this.formula(term.left, { hypothesis: true, step: step });
    const right = this.formula(term.right, { hypothesis: false, injective: step });
    if (left === null || right === null) {
      return null;
    }
    const universal = this.used(vars, [term.left]);
    const existential = this.used(vars, [term.right]).filter(v => !universal.includes(v));
    const conclusion = existential.length ? W.fill(c.get("exists"), { 1: this.list(existential), 2: GoalWriter.under(right.tex) }) : right.tex;
    const body = this.forall(universal.concat(step && !named ? [{ step: step }] : []), left.tex + " " + c.get("implies") + " " + conclusion);
    return injective ? W.fill(c.get("injective"), { 1: GoalWriter.under(body) }) : body;
  }

  /**
   * Writes a hypothesis or a conclusion: facts, constraints, their
   * conjunctions and disjunctions, and nested correspondences.
   *
   * @param {Object} node The formula.
   * @param {Object} ctx Where it is: hypothesis (true in the hypothesis), step
   *   (the step of the injective event of the hypothesis), injective (the
   *   same, in the conclusion), before (the step that the events of a nested
   *   correspondence precede).
   * @return {Object|null} {tex, level}, or null.
   */
  formula(node: any, ctx: any) {
    const W = LatexWriter;
    if (node.kind === "BinOp" && (node.op === "&&" || node.op === "||")) {
      const op = W.OPS[node.op];
      const l = this.formula(node.left, ctx);
      const r = this.formula(node.right, ctx);
      if (l === null || r === null) {
        return null;
      }
      return { tex: W.paren(l, op.level + 1) + " " + this.conv.get(op.conv) + " " + W.paren(r, op.level), level: op.level };
    }
    if (node.kind === "BinOp" && node.op === "==>") {
      return this.nested(node, ctx);
    }
    if (node.kind === "Ident" && (node.name === "true" || node.name === "false")) {
      return { tex: node.name === "true" ? "\\top" : "\\bot", level: W.ATOM };
    }
    const fact = this.fact(node, ctx, false);
    return fact || this.writer.termLevel(node);
  }

  /**
   * Writes a fact: what the attacker knows, a message, an event or a row of a
   * table, in the trace or at its step.
   *
   * @param {Object} node The fact.
   * @param {Object} ctx Where it is (see formula).
   * @param {boolean} negated True when the fact never happens.
   * @return {Object|null} {tex, level}, or null when the node is not a fact.
   */
  fact(node: any, ctx: any, negated: boolean) {
    const W = LatexWriter;
    const c = this.conv;
    const member = (element, set) => ({ tex: element + (negated ? " \\notin " : " \\in ") + set, level: GoalWriter.FACT_LEVEL });
    const phase = n => (n === undefined || n === null ? "" : "\\ (" + W.fill(c.get("phase"), { 1: String(n) }) + ")");
    if (node.kind === "App" && node.fn.name === "attacker" && node.args.length === 1) {
      const known = node.phase === undefined || node.phase === null ? c.get("knowledge") : W.fill(c.get("knowledgePhase"), { 1: String(node.phase) });
      return member(this.writer.term(node.args[0]), known);
    }
    if (node.kind === "App" && node.fn.name === "mess" && node.args.length === 2) {
      const sent = member(W.fill(c.get("out"), { 1: this.writer.term(node.args[0]), 2: this.writer.term(node.args[1]) }), "t");
      return { tex: sent.tex + phase(node.phase), level: sent.level };
    }
    if (node.kind !== "GEvent" && node.kind !== "GTable") {
      return null;
    }
    const element = node.kind === "GEvent" ? this.event(node) : this.row(node);
    if (element === null) {
      return null;
    }
    const at = node.at ? this.writer.ident(node.at.name, "var") : null;
    const injective = node.kind === "GEvent" && node.injective;
    if (injective && ctx.hypothesis && ctx.step) {
      return { tex: W.fill(c.get("at"), { 1: element, 2: ctx.step }), level: GoalWriter.FACT_LEVEL };
    }
    if (injective && !ctx.hypothesis && ctx.injective) {
      const mapped = W.fill(c.get("injectiveStep"), { 1: ctx.injective });
      return at
        ? { tex: W.fill(c.get("at"), { 1: element, 2: at }) + " " + c.get("and") + " " + at + " = " + mapped, level: W.OPS["&&"].level }
        : { tex: W.fill(c.get("at"), { 1: element, 2: mapped }), level: GoalWriter.FACT_LEVEL };
    }
    if (at) {
      const placed = W.fill(c.get("at"), { 1: element, 2: at });
      return ctx.before
        ? { tex: placed + " " + c.get("and") + " " + at + " " + c.get("leq") + " " + ctx.before, level: W.OPS["&&"].level }
        : { tex: placed, level: GoalWriter.FACT_LEVEL };
    }
    if (ctx.before) {
      const step = this.fresh();
      return { tex: W.fill(c.get("exists"), { 1: step + " " + c.get("leq") + " " + ctx.before, 2: W.fill(c.get("at"), { 1: element, 2: step }) }), level: 0 };
    }
    return { tex: element + (negated ? " \\notin " : " \\in ") + "t" + phase(node.phase), level: GoalWriter.FACT_LEVEL };
  }

  /**
   * Writes a nested correspondence F' ==> H': its event at a step, which the
   * events of H' precede.
   *
   * @param {Object} node The nested correspondence.
   * @param {Object} ctx Where it is (see formula).
   * @return {Object|null} {tex, level}, or null.
   */
  nested(node: any, ctx: any) {
    const W = LatexWriter;
    const c = this.conv;
    const inner = node.left;
    const element = inner.kind === "GEvent" ? this.event(inner) : null;
    if (element === null) {
      return null;
    }
    const named = inner.at ? this.writer.ident(inner.at.name, "var") : null;
    const step = named || this.fresh();
    const then = this.formula(node.right, { ...ctx, hypothesis: false, before: step });
    if (then === null) {
      return null;
    }
    const and = " " + c.get("and") + " ";
    const placed = W.fill(c.get("at"), { 1: element, 2: step }) + (named && ctx.before ? and + step + " " + c.get("leq") + " " + ctx.before : "");
    const body = placed + and + W.paren(then, W.OPS["&&"].level);
    return named ? { tex: body, level: W.OPS["&&"].level }
      : { tex: W.fill(c.get("exists"), { 1: step + (ctx.before ? " " + c.get("leq") + " " + ctx.before : ""), 2: body }), level: 0 };
  }

  /**
   * Finds the injective event of a hypothesis.
   *
   * @param {Object} node The hypothesis.
   * @return {Object|null} The event, or null.
   */
  injectiveEvent(node: any) {
    if (node.kind === "GEvent") {
      return node.injective ? node : null;
    }
    if (node.kind === "BinOp" && node.op === "&&") {
      return this.injectiveEvent(node.left) || this.injectiveEvent(node.right);
    }
    return null;
  }

  /**
   * Writes the event of a fact, with the convention of the events.
   *
   * @param {Object} node The fact event(e(M)).
   * @return {string|null} The LaTeX, or null.
   */
  event(node: any): string | null {
    const e = node.args.length === 1 ? node.args[0] : null;
    let head = null;
    if (e && e.kind === "App") {
      head = this.writer.application(e.fn.name, e.args.map(a => this.writer.termLevel(a)), "event");
    } else if (e && e.kind === "Ident") {
      head = this.writer.application(e.name, null, "event");
    }
    return head === null ? null : LatexWriter.fill(this.conv.get("event"), { 1: head });
  }

  /**
   * Writes the row of a fact table(tbl(M)), with the convention of insert.
   *
   * @param {Object} node The fact.
   * @return {string|null} The LaTeX, or null.
   */
  row(node: any): string | null {
    const r = node.arg;
    if (!r || r.kind !== "App") {
      return null;
    }
    return LatexWriter.fill(this.conv.get("insert"), { 1: this.writer.application(r.fn.name, r.args.map(a => this.writer.termLevel(a)), "table") });
  }

  /**
   * Writes the secrecy of a variable of the process: no trace reveals it, or,
   * real or random, the attacker cannot tell it from a fresh value.
   *
   * @param {Object} q The query "secret x".
   * @return {string|null} The LaTeX, or null.
   */
  secret(q: any): string | null {
    const W = LatexWriter;
    const c = this.conv;
    const name = this.writer.ident(q.name.name, "var");
    const options = (q.options || []).map(o => o.name && o.name.name);
    if (!options.includes("real_or_random") && !options.includes("pv_real_or_random")) {
      return W.fill(c.get("traces"), { 1: GoalWriter.under(name + " \\notin " + c.get("knowledge")) }) + this.publicVars(q.publicVars);
    }
    const type = this.typeOf(q.name.name);
    if (type === null) {
      return null;
    }
    const fresh = name + "'";
    const left = "\\pi[" + W.fill(c.get("out"), { 1: "c", 2: name }) + "]";
    const right = "\\pi[" + W.fill(c.get("new"), { 1: fresh, 2: this.writer.type(type) }) + ".\\ " + W.fill(c.get("out"), { 1: "c", 2: fresh }) + "]";
    return W.fill(c.get("equivalent"), { 1: left, 2: right }) + this.publicVars(q.publicVars);
  }

  /**
   * Writes the non-interference of some names: the process does not tell
   * apart any of their values (or those of their among).
   *
   * @param {Array<Object>} items The names, each with its among or null.
   * @return {string} The LaTeX.
   */
  noninterf(items: any[]): string {
    const W = LatexWriter;
    const c = this.conv;
    const many = items.length > 1;
    const binds = [];
    const left = [];
    const right = [];
    items.forEach((item, i) => {
      const m = many ? "M_{" + (i + 1) + "}" : "M";
      const n = many ? "N_{" + (i + 1) + "}" : "N";
      const x = this.writer.ident(item.name.name, "var");
      binds.push(m + ", " + n + (item.among ? " \\in \\{" + item.among.map(t => this.writer.term(t)).join(", ") + "\\}" : ""));
      left.push(W.fill(c.get("substitution"), { 1: m, 2: x }));
      right.push(W.fill(c.get("substitution"), { 1: n, 2: x }));
    });
    const body = W.fill(c.get("equivalent"), { 1: "\\pi\\{" + left.join("," + GoalWriter.BREAK) + "\\}", 2: "\\pi\\{" + right.join("," + GoalWriter.BREAK) + "\\}" });
    return W.fill(c.get("forall"), { 1: binds.join("," + GoalWriter.BREAK), 2: GoalWriter.under(body) });
  }

  /**
   * Writes the resistance of a weak secret to offline guessing: in a phase
   * after the protocol, the attacker cannot tell it from a fresh guess.
   *
   * @param {string} name The secret.
   * @return {string|null} The LaTeX, or null.
   */
  weakSecret(name: string): string | null {
    const W = LatexWriter;
    const c = this.conv;
    const type = this.typeOf(name);
    if (type === null) {
      return null;
    }
    const w = this.writer.ident(name, "var");
    const guess = w + "'";
    const analysis = this.writer.analysis;
    const phase = W.fill(c.get("phase"), { 1: String((analysis && analysis.check.maxPhase || 0) + 1) }) + ".\\ ";
    const left = "\\pi " + c.get("par") + " " + phase + W.fill(c.get("out"), { 1: "c", 2: w });
    const right = "\\pi " + c.get("par") + " " + phase + W.fill(c.get("new"), { 1: guess, 2: this.writer.type(type) }) + ".\\ " + W.fill(c.get("out"), { 1: "c", 2: guess });
    return W.fill(c.get("equivalent"), { 1: left, 2: right });
  }

  /**
   * Writes the observational equivalence of the two sides of a biprocess:
   * the process where each diff gives its left term, and where it gives its
   * right one. Aka choice.
   *
   * @return {string} The LaTeX.
   */
  biprocess(): string {
    const W = LatexWriter;
    const c = this.conv;
    const diff = W.fill(c.get("choice"), { 1: "x", 2: "y" });
    const side = value => W.fill(c.get("projection"), { 1: W.fill(c.get("reduces"), { 1: diff, 2: value }) });
    return W.fill(c.get("equivalent"), { 1: side("x"), 2: side("y") });
  }

  /**
   * Writes the observational equivalence of the two processes of
   * "equivalence P Q".
   *
   * @param {Array<Object>} processes The two processes.
   * @return {string} The LaTeX.
   */
  equivalence(processes: any[]): string {
    const side = (p, i) => (p && p.kind === "Call" ? this.writer.action(p) : "\\pi_{" + (i + 1) + "}");
    return LatexWriter.fill(this.conv.get("equivalent"), { 1: side(processes[0], 0), 2: side(processes[1], 1) });
  }

  /**
   * Writes the variables that the attacker reads.
   *
   * @param {Array<Object>} vars The variables, or none.
   * @return {string} The LaTeX, empty without variables.
   */
  publicVars(vars: any[]): string {
    return vars && vars.length ? "\\quad \\mathsf{public\\_vars}\\ " + vars.map(v => this.writer.ident(v.name, "var")).join(", ") : "";
  }

  /**
   * Writes "for all" over some variables, with their types.
   *
   * @param {Array<Object>} vars The variables of the declaration, and
   *   steps {step}.
   * @param {string} body The formula under them.
   * @return {string} The LaTeX.
   */
  forall(vars: any[], body: string): string {
    return vars.length ? LatexWriter.fill(this.conv.get("forall"), { 1: this.list(vars), 2: GoalWriter.under(body) }) : body;
  }

  /**
   * Gives the formula under a quantifier: it may start on the next line,
   * and it stays out of a group (which fill makes of a part that ends with
   * a command), so that it can break too.
   *
   * @param {string} body The formula.
   * @return {string} The LaTeX.
   */
  static under(body: string): string {
    return GoalWriter.BREAK + body + " ";
  }

  /**
   * Writes a list of variables with their types; steps (of type time) have
   * none.
   *
   * @param {Array<Object>} vars The variables of the declaration, and
   *   steps {step}.
   * @return {string} The LaTeX.
   */
  list(vars: any[]): string {
    return vars.map(v => {
      if (v.step) {
        return v.step;
      }
      const name = this.writer.ident(v.name.name, "var");
      return v.type.name === "time" ? name : LatexWriter.fill(this.conv.get("typed"), { 1: name, 2: this.writer.type(v.type.name) });
    }).join("," + GoalWriter.BREAK);
  }

  /**
   * Gives the variables of a declaration that occur in some formulas.
   *
   * @param {Array<Object>} vars The variables of the declaration.
   * @param {Array<Object>} nodes The formulas.
   * @return {Array<Object>} The variables, in their order.
   */
  used(vars: any[], nodes: any[]): any[] {
    const names = new Set();
    nodes.forEach(node => GoalWriter.names(node, names));
    return (vars || []).filter(v => names.has(v.name.name));
  }

  /**
   * Collects the identifiers of a formula, and the steps of its facts.
   *
   * @param {Object} node The formula.
   * @param {Set<string>} names The set to fill.
   */
  static names(node: any, names: Set<any>) {
    if (!node || typeof node !== "object") {
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(item => GoalWriter.names(item, names));
      return;
    }
    if (node.kind === "Ident") {
      names.add(node.name);
    }
    if (node.at && node.at.name) {
      names.add(node.at.name);
    }
    for (const [key, value] of Object.entries(node)) {
      if (key !== "fn" && key !== "at" && value && typeof value === "object") {
        GoalWriter.names(value, names);
      }
    }
  }

  /**
   * Gives a name for a step that the goal does not use.
   *
   * @return {string} The name.
   */
  fresh(): string {
    let name = GoalWriter.STEPS.find(step => !this.taken.has(step));
    for (let n = 1; !name; n++) {
      name = this.taken.has("i_" + n) ? null : "i_" + n;
    }
    this.taken.add(name);
    return name.replace(/_(\d+)$/, "_{$1}");
  }

  /**
   * Finds the type of a name of the model: free, constant, or made by new
   * in a process.
   *
   * @param {string} name The name.
   * @return {string|null} The type, or null.
   */
  typeOf(name: string): string | null {
    const analysis = this.writer.analysis;
    if (!analysis || !analysis.program) {
      return null;
    }
    for (const d of analysis.program.decls) {
      if ((d.kind === "FreeDecl" || d.kind === "ConstDecl") && d.names.some(n => n.name === name)) {
        return d.type.name;
      }
    }
    const found = [];
    GoalWriter.news(analysis.program, name, found);
    return found.length ? found[0] : null;
  }

  /**
   * Finds the types of the fresh names of a process with some name.
   *
   * @param {Object} node A part of the program.
   * @param {string} name The name.
   * @param {Array<string>} found The types found.
   */
  static news(node: any, name: string, found: string[]) {
    if (!node || typeof node !== "object" || found.length) {
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(item => GoalWriter.news(item, name, found));
      return;
    }
    if ((node.kind === "New" || node.kind === "TNew") && node.name && node.name.name === name && node.type) {
      found.push(node.type.name);
      return;
    }
    for (const [key, value] of Object.entries(node)) {
      if (key !== "leadingComments" && key !== "trailingComments" && value && typeof value === "object") {
        GoalWriter.news(value, name, found);
      }
    }
  }
}
// ----------------------------------------------------------------
