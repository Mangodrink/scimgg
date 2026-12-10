import { beforeOffset, decision, tech, walkTo } from '../../../tech';
import { yama } from './binding';

const lane = yama.waveLane({
  lead: [30, 36],
  markers: [
    [30, 38],
    [30, 36],
    [30, 34],
  ],
  home: [30, 40],
});

export default tech({
  id: 'yama-wave-lane',
  title: 'Hold the wave lane',
  goalVersion: 1,
  evidence: ['docs/encounters/yama-facts-spec.md#wave-timing'],
  situation: yama.wavesOnly({ start: [30, 40], throughTick: 97 }),
  places: lane.places,
  guidance: lane.guidance,
  sections: [
    {
      id: 'cross-and-return',
      count: 3,
      start: lane.start,
      example: [
        decision('Wave four tiles ahead: run to the first marker.', beforeOffset(1, walkTo([30, 38]))),
        decision('Next wave: run to the second marker.', beforeOffset(14, walkTo([30, 36]))),
        decision('Last wave: run to the third marker.', beforeOffset(20, walkTo([30, 34]))),
        beforeOffset(38, walkTo([30, 40])),
      ],
      summary: 'When a wave is four tiles ahead, run to the next marker and let it pass beneath you.',
      goal: lane.goal,
    },
  ],
});
