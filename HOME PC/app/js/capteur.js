/* Tourne à part, au rythme du son : transmet le micro par petits blocs. */
registerProcessor('capteur', class extends AudioWorkletProcessor {
  constructor() { super(); this.bloc = new Float32Array(2048); this.n = 0; }
  process([entree]) {
    const voie = entree[0];
    if (voie) for (let i = 0; i < voie.length; i++) {
      this.bloc[this.n++] = voie[i];
      if (this.n === this.bloc.length) { this.port.postMessage(this.bloc.slice()); this.n = 0; }
    }
    return true;
  }
});
