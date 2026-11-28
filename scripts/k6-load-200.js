/**
 * Escenario reproducible de carga en k6 para 200 jugadores distintos en Bolita Online.
 *
 * Ejecución con k6 (si está instalado en el sistema):
 *   k6 run -e BASE_URL=http://localhost:4000/api scripts/k6-load-200.js
 *
 * Ejecución reproducible integrada en Node.js + NestJS + Neon (bolita_test) con conciliación automática:
 *   npm run test:load200
 */
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  scenarios: {
    early_and_closing_spike_200_players: {
      executor: 'ramping-vus',
      startVUs: 10,
      stages: [
        { duration: '5s', target: 50 },
        { duration: '10s', target: 200 },
        { duration: '5s', target: 200 },
        { duration: '5s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<2500', 'p(99)<4000'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000/api';

export default function () {
  const statusRes = http.get(`${BASE_URL}/table/status`, {
    headers: { 'X-Requested-With': 'bolita-web' },
  });
  check(statusRes, {
    'table status 200': (r) => r.status === 200,
  });
  sleep(0.2);
}
