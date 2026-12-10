import { burstTech } from './burstDrill';

export default burstTech({
  id: 'yama-crash-read',
  title: 'Dodge the fireballs',
  goalVersion: 3,
  about: 'See which way the three fireballs line up, then step one tile to the side. Three in a row.',
  buildsOn: 'yama-mage-crash',
  perfect: false,
  summary:
    'Three Shadow Crashes come in a row. The first line of fireballs runs north–south or east–west, the second is diagonal, the third runs the other way. Step to the side of each.',
  evidence: [],
});
