import next from 'eslint-config-next';

export default [...next, { ignores: ['.next.nosync/**', 'e2e/**'] }];
