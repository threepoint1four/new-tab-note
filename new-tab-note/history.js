// Undo and redo as a list of snapshots: { text, at }, where at is the caret or null.
const STEPS = 200;
const CHARACTERS = 1e6; // keeps the saved history well inside Chrome's 10 MB
const PAUSE = 700;
const LONGEST_BURST = 2500;

export class History {
  #now; #undo; #redo;
  #lastEdit = 0;
  #burst = 0;

  constructor(now, undo = [], redo = []) {
    this.#now = now;
    this.#undo = [...undo];
    this.#redo = [...redo];
  }

  // A burst of typing is one step. ownStep marks a single action, such as a tick or a paste.
  record(snap, ownStep, time) {
    if (snap.text === this.#now.text) return;
    if (ownStep || time - this.#lastEdit > PAUSE || time - this.#burst > LONGEST_BURST) {
      this.#undo.push(this.#now);
      this.#burst = time;
      this.#trim();
    }
    this.#lastEdit = ownStep ? -Infinity : time;
    this.#redo = [];
    this.#now = snap;
  }

  undo() { return this.#step(this.#undo, this.#redo); }
  redo() { return this.#step(this.#redo, this.#undo); }
  saved() { return { undo: this.#undo, redo: this.#redo }; }

  #step(from, to) {
    if (!from.length) return null;
    to.push(this.#now);
    this.#now = from.pop();
    this.#lastEdit = -Infinity;
    return this.#now;
  }

  #trim() {
    let total = 0;
    let keep = 0;
    for (let i = this.#undo.length - 1; i >= 0 && keep < STEPS; i--) {
      total += this.#undo[i].text.length;
      if (total > CHARACTERS && keep) break;
      keep++;
    }
    this.#undo = this.#undo.slice(this.#undo.length - keep);
  }
}
