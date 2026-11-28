// Platzhalter für kommende Ebenen (Flugzeuge, Schiffe). Sie nutzen später MovingLayer aus base.js.
import { Layer } from './base.js';

export class ComingSoonLayer extends Layer {
  constructor(id, label, icon) {
    super({ id, label, icon, soon: true });
  }
}
