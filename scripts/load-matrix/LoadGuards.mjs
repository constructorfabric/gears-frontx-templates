/**
 * `LoadGuards` — the load guards, each judged against the merge base.
 * No absolute budgets and no stored values: every guard compares the median
 * the tree under test (head) measured with the median its merge base
 * measured in the same job, and fails when head exceeds the base by more
 * than the noise margin. One margin serves every guard. The contract is
 * `cpt-frontx-workspace-templates-constraint-merge-base-gates`
 * (architecture/workspace-templates/DESIGN.md).
 *
 * Guards over HTTP/2 + gzip, Fast 4G + 4x CPU, cold:
 *   - shell boot (first render = `#root` ≥ 1 child via `measureBoot`)
 *   - shell + startup extensions
 *   - session shell+1, shell+5-sequential, shell+5-parallel-startup
 *   - MFE load-to-mount
 * and HTTP/1.1 shell boot on the office-LAN and Fast 4G profiles.
 *
 * A median that is not a positive finite number — the base's or the
 * head's — is a missing measurement: the judge throws, so no guard passes
 * without both numbers.
 *
 * Failing guards are returned as findings (the runner records them in
 * the out file, not fixed here).
 *
 * One class per file (OOP). Pure — no I/O.
 */

/** @typedef {'h2' | 'http1'} Protocol */
/** @typedef {'fast-4g' | 'office-lan'} Profile */
/** @typedef {'none' | 'gzip' | 'brotli'} Compression */
/** @typedef {'shell+1' | 'shell+5-sequential' | 'shell+5-parallel-startup'} SessionKind */

/**
 * @typedef {Object} GuardCell
 * @property {Protocol} protocol
 * @property {Profile} profile
 * @property {Compression} compression
 * @property {'cold' | 'warm' | 'upgrade'} cacheState
 */

/**
 * @typedef {Object} GuardResult
 * @property {boolean} pass
 * @property {number} headMs
 * @property {number} baseMs
 * @property {number} allowed
 * @property {number} ratio headMs / baseMs
 * @property {string} [finding]
 * @property {GuardCell} cell
 * @property {string} guard
 */

export class LoadGuards {
  /** @type {number} */
  #noiseMargin;

  /**
   * @param {Object} opts
   * @param {number} opts.noiseMargin
   */
  constructor({ noiseMargin }) {
    this.#noiseMargin = noiseMargin;
  }

  /**
   * @param {string} guard
   * @param {string} tree `base` or `head`
   * @param {unknown} ms
   * @returns {number}
   * @private
   */
  static #requireMeasurement(guard, tree, ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) {
      throw new Error(
        `[load-matrix] ${guard}: the ${tree} measurement ${JSON.stringify(ms)} is absent or not a positive number; the guard fails closed`,
      );
    }
    return ms;
  }

  /**
   * @param {Object} p
   * @returns {GuardResult}
   * @private
   */
  #judge({ headMs, baseMs, guard, cell }) {
    LoadGuards.#requireMeasurement(guard, 'base', baseMs);
    LoadGuards.#requireMeasurement(guard, 'head', headMs);
    const allowed = Math.ceil(baseMs * (1 + this.#noiseMargin));
    const pass = headMs <= allowed;
    /** @type {GuardResult} */
    const result = { pass, headMs, baseMs, allowed, ratio: headMs / baseMs, cell, guard };
    if (!pass) {
      result.finding =
        `${guard}: head ${headMs}ms vs merge base ${baseMs}ms (allowed ${allowed}ms ` +
        `at the ${Math.round(this.#noiseMargin * 100)}% noise margin) — ${guard} regressed in cell ${JSON.stringify(cell)}`;
    }
    return result;
  }

  /**
   * @param {string} guard
   * @param {Object} p
   * @param {number} p.headMs
   * @param {number} p.baseMs
   * @param {Profile} p.profile
   * @param {Protocol} p.protocol
   * @param {Compression} p.compression
   * @returns {GuardResult}
   * @private
   */
  #judgeCold(guard, { headMs, baseMs, profile, protocol, compression }) {
    return this.#judge({ headMs, baseMs, guard, cell: { protocol, profile, compression, cacheState: 'cold' } });
  }

  /**
   * Shell boot guard. First render = `#root` ≥ 1 child via `measureBoot`.
   *
   * @param {{ headMs: number, baseMs: number, profile: Profile, protocol: Protocol, compression: Compression }} opts
   * @returns {GuardResult}
   */
  judgeBoot(opts) {
    return this.#judgeCold('shell boot', opts);
  }

  /**
   * Shell + startup extensions guard: navigation until the startup
   * extensions have loaded.
   *
   * @param {{ headMs: number, baseMs: number, profile: Profile, protocol: Protocol, compression: Compression }} opts
   * @returns {GuardResult}
   */
  judgeStartupExtensions(opts) {
    return this.#judgeCold('shell + startup extensions', opts);
  }

  /**
   * Session guard (shell+1, shell+5 sequential, shell+5 parallel startup).
   *
   * @param {{ headMs: number, baseMs: number, sessionKind: SessionKind, profile: Profile, protocol: Protocol, compression: Compression }} opts
   * @returns {GuardResult}
   */
  judgeSession({ sessionKind, ...opts }) {
    return this.#judgeCold(`session ${sessionKind}`, opts);
  }

  /**
   * MFE load-to-mount guard: menu click to the MFE mounted in the screen
   * container.
   *
   * @param {{ headMs: number, baseMs: number, profile: Profile, protocol: Protocol, compression: Compression }} opts
   * @returns {GuardResult}
   */
  judgeMfeLoadToMount(opts) {
    return this.#judgeCold('MFE load-to-mount', opts);
  }

  /**
   * MFE load-to-reveal guard: menu click to the screen's own style gate
   * reporting `data-mfe-styles="applied"` (the mounted content is visible).
   * Judged like load-to-mount: head against the merge base at the noise
   * margin, no absolute budget. A tree without a `[data-mfe-style-gate]`
   * element measures no reveal; the runner reports that comparison as
   * observational instead of calling this guard.
   *
   * @param {{ headMs: number, baseMs: number, profile: Profile, protocol: Protocol, compression: Compression }} opts
   * @returns {GuardResult}
   */
  judgeMfeLoadToReveal(opts) {
    return this.#judgeCold('MFE load-to-reveal', opts);
  }

  /**
   * Session reveal guard (real mounts only): boot plus the session's
   * load-to-reveal times, compared the way the session's mount times are.
   * A base without the style gate measures no reveal; the runner reports
   * the comparison as observational instead of calling this guard.
   *
   * @param {{ headMs: number, baseMs: number, sessionKind: SessionKind, profile: Profile, protocol: Protocol, compression: Compression }} opts
   * @returns {GuardResult}
   */
  judgeSessionReveal({ sessionKind, ...opts }) {
    return this.#judgeCold(`session reveal ${sessionKind}`, opts);
  }

  /**
   * HTTP/1.1 shell boot (office-LAN or Fast 4G): head ≤ base ×
   * (1 + noiseMargin).
   *
   * @param {{ profile: Profile, headMs: number, baseMs: number }} opts
   * @returns {GuardResult}
   */
  judgeHttp1Boot({ profile, headMs, baseMs }) {
    return this.#judgeCold(`HTTP/1.1 ${profile} shell boot`, {
      headMs,
      baseMs,
      profile,
      protocol: 'http1',
      compression: 'none',
    });
  }
}
