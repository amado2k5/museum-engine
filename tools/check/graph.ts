// The check `graph`: the records of the museum fit into its graph database, and every name that a question of the graph
// Worker uses is one that the sync writes. It counts the projection (tools/graph/) and asks no database.
import { graphSchema } from '../graph/project.ts';
import { planData, planFaults } from '../graph/plan.ts';
import { questionFaults } from '../graph/questions.ts';
import type { Check } from './lib.ts';

export const graphCheck: Check = {
  name: 'graph',
  about: 'the records fit into the graph database, and its questions name only what is there',
  run() {
    const file = 'schema/graph.json';
    const names = questionFaults(graphSchema());
    const { plan } = planData();
    const left = plan.left_out.cut + plan.left_out.no_step;
    graphCheck.note = `${plan.nodes} nodes, ${plan.relationships} relationships${left ? `, ${left} records left out` : ''}`;
    return [...names, ...planFaults(plan)].map((message) => ({ file, message }));
  },
};
