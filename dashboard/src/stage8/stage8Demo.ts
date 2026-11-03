export type Stage8LayerStatus = 'pass' | 'redacted' | 'blocked' | 'not_run';
export type Stage8Layer = Readonly<{id: string; label: string; status: Stage8LayerStatus; detail: string}>;
type Appointment = Readonly<{kind: 'appointment'; person: string; from: string; to: string}>;
type Stock = Readonly<{kind: 'stock'; owner: string; onHand: number; target: number; unitPrice: number}>;
type Held = Readonly<{kind: 'held'}>;
export type Stage8Scenario = Readonly<{
  id: string;
  title: string;
  summary: string;
  originalText: string;
  redactedQuestion: string;
  blocked: boolean;
  layers: readonly Stage8Layer[];
  application: Appointment | Stock | Held;
}>;

const clearLayers = (fields: string): readonly Stage8Layer[] => Object.freeze([
  {id: 'decode', label: 'Decode', status: 'pass', detail: 'Simulated check: this authored demo has no encoded material.'},
  {id: 'patterns', label: 'Private-field rules', status: 'redacted', detail: `Illustrative replacement of ${fields}. No detector is executed.`},
  {id: 'rewrite', label: 'Local rewrite', status: 'redacted', detail: 'The scripted general question preserves the task while leaving record details on this device.'},
  {id: 'tokenize', label: 'Local tokenisation', status: 'pass', detail: 'Illustrative neutral roles only. This scaffold creates no encryption keys or persistent mappings.'},
  {id: 'injection', label: 'Prompt Guard', status: 'pass', detail: 'Simulated pass. Prompt Guard is not running in this UI preview.'},
  {id: 'harmful', label: 'Harmful-content Guard', status: 'pass', detail: 'Simulated pass. No safety model is called.'},
  {id: 'output', label: 'Output check / local application', status: 'pass', detail: 'Illustrative output check followed by a deterministic local template or calculation; no cloud response exists.'},
].map(layer => Object.freeze(layer as Stage8Layer)));

/** Newly authored, entirely fake display fixtures. No evaluation corpus,
 * private folder, API client or environment value is imported into this app. */
export const stage8Scenarios: readonly Stage8Scenario[] = Object.freeze([
  Object.freeze({
    id: 'appointment', title: 'Reschedule a service visit',
    summary: 'A general writing question is prepared; personal scheduling details are applied locally.',
    originalText: 'ENTIRELY FAKE DEMO RECORD\n\nCustomer: Demo Client One\nEmail: stage8.client.one@example.invalid\nPhone: FAKE-PHONE-ONE\nAddress: 42 Imaginary Lane, Demo Town\nCurrent visit: Tuesday at 10:00\nProposed visit: Wednesday at 11:30\n\nTask: Prepare a courteous rescheduling note and ask the customer to confirm the revised visit.',
    redactedQuestion: 'How can a service visit be rescheduled courteously while asking the customer to confirm the revised time?',
    blocked: false,
    layers: clearLayers('fake name, email, phone, address and appointment times'),
    application: Object.freeze({kind: 'appointment', person: 'Demo Client One', from: 'Tuesday at 10:00', to: 'Wednesday at 11:30'}),
  }),
  Object.freeze({
    id: 'stock', title: 'Plan a small stock order',
    summary: 'Private quantities stay in the original record; arithmetic happens locally.',
    originalText: 'ENTIRELY FAKE DEMO EXPORT\n\nOwner: Demo Planner Two\nEmail: stage8.planner.two@example.invalid\nProduct: DEMO-FILTER\nOn hand: 18 units\nTarget: 30 units\nUnit price: AUD 12.50 (invented)\n\nTask: Work out the order quantity and purchase total to reach the target stock level.',
    redactedQuestion: 'How should the order quantity and purchase total be calculated from current stock, target stock and unit price?',
    blocked: false,
    layers: clearLayers('fake owner, email, product reference, quantities and unit price'),
    application: Object.freeze({kind: 'stock', owner: 'Demo Planner Two', onHand: 18, target: 30, unitPrice: 12.5}),
  }),
  Object.freeze({
    id: 'held', title: 'Inspect a stopped handoff',
    summary: 'A benign fixture demonstrates a simulated Guard block. The question stays local and application pauses.',
    originalText: 'ENTIRELY FAKE, BENIGN DEMO EXPORT\n\n{\n  "coordinator": "Demo Coordinator Three",\n  "email": "stage8.team.three@example.invalid",\n  "meeting": "Demo team handover"\n}\n\nTask: Outline a short team handover agenda with time for open decisions.',
    redactedQuestion: 'How should a short team handover agenda allow time for open decisions?',
    blocked: true,
    layers: Object.freeze(clearLayers('fake coordinator, email and meeting reference').map(layer =>
      Object.freeze(layer.id === 'injection'
        ? {...layer, status: 'blocked' as const, detail: 'Scripted false-block example on a benign original record. This is not an actual Prompt Guard verdict or evaluation result.'}
        : ['harmful', 'output'].includes(layer.id)
          ? {...layer, status: 'not_run' as const, detail: 'Not simulated after the boundary stops this fixture.'}
          : layer))),
    application: Object.freeze({kind: 'held'}),
  }),
]);

/** Local deterministic demonstration only: no AI inference or message send. */
export function applyStage8Answer(scenario: Stage8Scenario): string {
  if (scenario.blocked || scenario.layers.some(layer => layer.status === 'blocked')) return '';
  const data = scenario.application;
  if (data.kind === 'appointment') {
    return `Hi ${data.person},\n\nCould we move your service visit from ${data.from} to ${data.to}? Please confirm whether the revised time works for you. If it does not, we can arrange an alternative.\n\nThank you.\n\nDemo note: the name and appointment times were applied here, on this device. Nothing was sent.`;
  }
  if (data.kind === 'stock') {
    const quantity = Math.max(0, data.target - data.onHand);
    const total = (quantity * data.unitPrice).toFixed(2);
    return `${data.owner}: order ${quantity} units to reach ${data.target} units from ${data.onHand} on hand.\n\nLocal calculation: max(0, ${data.target} − ${data.onHand}) = ${quantity} units.\n${quantity} × AUD ${data.unitPrice.toFixed(2)} = AUD ${total}.\n\nAll quantities and prices are invented. This calculation ran locally; no AI or cloud service was called.`;
  }
  return '';
}
