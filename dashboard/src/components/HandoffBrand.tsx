import './HandoffBrand.css';

/** The approved Handoff mark and wordmark, shared without visual variants. */
export function HandoffBrand(){
  return <span className="handoff-brand"><span className="handoff-brand__mark" aria-hidden="true"><i/><i/></span><strong className="handoff-brand__wordmark">Handoff</strong></span>;
}
