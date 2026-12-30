import { Component } from "react";
import type { ReactNode } from "react";

/** Évite une page blanche si un écran plante. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="wrap narrow">
        <h1>Cette page n'a pas pu s'afficher</h1>
        <p style={{ margin: "1rem 0" }}>Rechargez-la. Si le problème continue, revenez à l'accueil.</p>
        <div className="actions">
          <button className="btn primary" onClick={() => location.reload()}>Recharger</button>
          <a className="btn" href="/">Accueil</a>
        </div>
      </div>
    );
  }
}
