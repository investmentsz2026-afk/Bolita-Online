import { APP_CONFIG } from '../config/constants';

export type UserRole = 'JUGADOR' | 'MODERADOR' | 'ADMINISTRADOR';
export type UserStatus = 'ACTIVO' | 'BLOQUEADO';
export type MovementType =
  | 'RECARGA'
  | 'RETIRO_RESERVA'
  | 'RETIRO_PAGO'
  | 'RETIRO_CANCELACION'
  | 'CORRECCION_SUMA'
  | 'CORRECCION_RESTA'
  | 'APUESTA'
  | 'PREMIO'
  | 'TRANSFERENCIA_ENVIADA'
  | 'TRANSFERENCIA_RECIBIDA'
  | 'BONO_BIENVENIDA'
  | 'BONO_REFERIDO';
export type MovementStatus = 'CONFIRMADO' | 'PENDIENTE' | 'PAGADO' | 'CANCELADO';
export type WithdrawalStatus = 'PENDIENTE' | 'PAGADO' | 'CANCELADO';
export type RoundStatus =
  | 'ABIERTA'
  | 'CERRADA_PENDIENTE'
  | 'LIQUIDADA'
  | 'INCIDENCIA';
export type TicketStatus = 'PENDIENTE' | 'GANADOR' | 'SIN_PREMIO';

export interface PublicRoundInfo {
  id: string;
  publicCode: string;
  status: RoundStatus;
  statusLabel: string;
  formatVersion: string;
  commitmentHash: string;
  payoutMultiplier: number;
  openedAt: string;
  closesAt: string;
  closedAt: string | null;
  revealedWinningNumber: number | null;
  revealedSecretHex: string | null;
  revealedAt: string | null;
  spinStartedAt: string | null;
  spinDurationMs: number;
  settledAt: string | null;
  winningTicketsCount: number | null;
  expectedTotalPayout: number | null;
  creditedTotalPayout: number | null;
  incidentReason: string | null;
  verificationPreimage: string | null;
  remainingSeconds?: number;
}

export interface PublicTableStatusResponse {
  hasOpenRound: boolean;
  statusLabel: string;
  headline: string;
  phase: number;
  serverTime: string;
  payoutMultiplier: number;
  saturatedNumbers?: number[];
  communityStats?: {
    registeredPlayersCount: number;
    lastRoundPlayersCount: number;
  };
  registeredPlayersCount?: number;
  lastRoundPlayersCount?: number;
  activeRound: PublicRoundInfo | null;
  previousClosedRound: PublicRoundInfo | null;
  latestRevealedRound: PublicRoundInfo | null;
  incident: {
    roundPublicCode: string | null;
    reason: string;
  } | null;
  environment?: {
    isDemo: boolean;
    databaseName: string;
    badgeLabel: string | null;
  };
}

export interface PlayerTicketItem {
  id: string;
  ticketCode: string;
  roundId: string;
  roundPublicId: string;
  roundStatus: RoundStatus;
  roundStatusLabel: string;
  chosenNumber: number;
  amount: number;
  multiplier: number;
  possiblePayout: number;
  status: TicketStatus;
  statusLabel: string;
  creditedPayout: number;
  payoutReference: string | null;
  resolvedAt: string | null;
  commitmentHash: string;
  acceptedAt: string;
  closesAt: string;
  revealedWinningNumber: number | null;
  revealedSecretHex: string | null;
  formatVersion: string;
}

export interface PublicRoundWinnerItem {
  ticketCode: string;
  playerName: string;
  playerPublicId: string;
  amount: number;
  prize: number;
}

export interface PublicRoundHistoryItem {
  publicCode: string;
  status: RoundStatus;
  statusLabel: string;
  formatVersion: string;
  commitmentHash: string;
  payoutMultiplier: number;
  openedAt: string;
  closesAt: string;
  revealedAt: string | null;
  revealedWinningNumber: number | null;
  revealedSecretHex: string | null;
  verificationPreimage: string | null;
  winnersCount?: number;
  creditedTotalPayout?: number;
  winners?: PublicRoundWinnerItem[];
}

export interface AdminRoundSummaryResponse {
  serverTime: string;
  round: PublicRoundInfo | null;
  totalTickets: number;
  totalWagered: number;
  maxPossibleLiability: number;
  maxExposurePerNumber?: number;
  realOperations?: {
    realOperationsEnabled: boolean;
    realBetsEnabled: boolean;
    realRechargesEnabled: boolean;
  };
  settlementMetrics: {
    winningTicketsCount: number;
    expectedTotalPayout: number;
    creditedTotalPayout: number;
    pendingTicketsCount: number;
    losingTicketsCount: number;
    hasIncident: boolean;
    incidentReason: string | null;
  };
  exposureByNumber: Array<{
    number: number;
    ticketCount: number;
    totalAmount: number;
    potentialPayout: number;
  }>;
  recentRounds: PublicRoundInfo[];
  incidents: PublicRoundInfo[];
}

export interface UserProfile {
  id: string;
  publicId: string;
  displayName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  balance: number;
  reservedBalance: number;
  dailyRechargeLimit?: number;
  createdAt: string;
}

export interface PlayerMovementItem {
  id: string;
  type: MovementType;
  status: MovementStatus;
  concept: string;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  reservedBefore: number;
  reservedAfter: number;
  reference: string;
  reason?: string | null;
  createdAt: string;
}

export interface StaffMovementItem extends PlayerMovementItem {
  internalNote?: string | null;
  idempotencyKey?: string;
  withdrawalId?: string | null;
  operationDay?: string;
  operator?: {
    id?: string;
    displayName: string;
    publicId: string;
    role: UserRole;
  };
  player?: {
    id: string;
    publicId: string;
    displayName: string;
  };
}

export interface ReferralStats {
  invitedCount: number;
  rewardedCount: number;
  maxRewardedInvites: number;
  remainingRewardSlots: number;
  totalEarned: number;
  maxTotalReward: number;
  bonusPerReferral: number;
  recentReferrals: Array<{
    publicId: string;
    displayName: string;
    createdAt: string;
    rewardAmount: number;
  }>;
}

export interface RegistrationBonusInfo {
  type: 'WELCOME' | 'REFERRAL';
  amount: number;
  referrerName?: string;
  referrerPublicId?: string;
  slotNumber?: number;
  maxSlots?: number;
}

export interface WelcomePromoResponse {
  welcomeBonusAmount: number;
  maxUsers: number;
  claimedCount: number;
  remainingSlots: number;
  isActive: boolean;
  referralBonusAmount: number;
  referralMaxRewardedInvites?: number;
}

export interface ReferralLookupResponse {
  valid: boolean;
  referrer: {
    publicId: string;
    displayName: string;
  } | null;
  bonusAmount: number;
  bonusAvailable?: boolean;
  remainingRewardSlots?: number;
  maxRewardedInvites?: number;
}

export interface AuthMeResponse {
  user: UserProfile;
  csrfToken: string;
  referralStats?: ReferralStats;
  tableState: {
    hasOpenRound: boolean;
    statusLabel: string;
    serverTime?: string;
    activeRound?: PublicRoundInfo | null;
    previousClosedRound?: PublicRoundInfo | null;
  };
  movements: PlayerMovementItem[];
}

export interface AdminPlayersResponse {
  totalRegisteredPlayers: number;
  matchingCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  queryPublicId: string | null;
  players: Array<{
    id: string;
    publicId: string;
    displayName: string;
    email: string;
    role: UserRole;
    status: UserStatus;
    balance: number;
    reservedBalance: number;
    createdAt: string;
  }>;
}

export interface ModeratorQuotaInfo {
  operationDay: string;
  timezone: string;
  serverTimeIso: string;
  dailyLimit: number;
  consumedToday: number;
  remainingToday: number;
}

export interface StaffAccessResponse {
  role: UserRole;
  status: UserStatus;
  displayName: string;
  publicId: string;
  canAccessDirectory: boolean;
  operationDay: string;
  timezone: string;
  serverTimeIso: string;
  quota: ModeratorQuotaInfo | null;
  title: string;
  description: string;
  permissions: Array<{
    code: string;
    label: string;
    granted: boolean;
    note?: string;
  }>;
}

export interface PendingWithdrawalSummary {
  id: string;
  amount: number;
  status: WithdrawalStatus;
  requestReference?: string | null;
  paymentReference?: string | null;
  cancelReason?: string | null;
  internalNote?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
  player?: {
    id: string;
    publicId: string;
    displayName: string;
    balance: number;
    reservedBalance: number;
    status: UserStatus;
  };
  reservedBy?: {
    displayName: string;
    publicId: string;
    role: UserRole;
  };
  resolvedBy?: {
    displayName: string;
    publicId: string;
    role: UserRole;
  } | null;
}

export interface CashierLookupResponse {
  player: {
    id: string;
    publicId: string;
    displayName: string;
    email?: string;
    role: UserRole;
    status: UserStatus;
    balance: number;
    reservedBalance: number;
    createdAt: string;
  };
  pendingWithdrawals: PendingWithdrawalSummary[];
  recentMovements: StaffMovementItem[];
}

export interface StaffMemberItem {
  id: string;
  publicId: string;
  displayName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  dailyRechargeLimit: number;
  consumedToday: number;
  remainingToday: number | null;
  createdAt: string;
}

export interface AdminRoundOperationsSummaryItem {
  publicCode: string;
  operationDay: string;
  status: RoundStatus;
  statusLabel: string;
  openedAt: string;
  closesAt: string;
  closedAt: string | null;
  revealedAt: string | null;
  settledAt: string | null;
  revealedWinningNumber: number | null;
  incidentReason: string | null;
  totalTickets: number;
  totalWagered: number;
  winningTicketsCount: number;
  losingTicketsCount: number;
  pendingTicketsCount: number;
  expectedTotalPayout: number;
  creditedTotalPayout: number;
  pendingPayoutAmount: number;
  discrepancyAmount: number;
  discrepantTicketsCount: number;
  betMovementsAmount: number;
  prizeMovementsAmount: number;
  netRoundGameResult: number;
  isOverduePending: boolean;
  hasDiscrepancy: boolean;
}

export interface AdminOperationsSummaryResponse {
  serverTime: string;
  selectedDate: string;
  currentOperationDay: string;
  timezone: string;
  availableDates: string[];
  autoCloseMonitor: {
    lastSuccessfulAutoCloseAt: string | null;
    lastAutoCloseSource: string | null;
    lastSettledRoundCode: string | null;
    overduePendingCount: number;
    overduePendingRounds: AdminRoundOperationsSummaryItem[];
    incidentCount: number;
    incidentRounds: AdminRoundOperationsSummaryItem[];
  };
  gameResult: {
    roundsCount: number;
    settledRoundsCount: number;
    openRoundsCount: number;
    pendingClosedRoundsCount: number;
    incidentRoundsCount: number;
    totalTickets: number;
    totalWagered: number;
    totalExpectedPrizes: number;
    totalCreditedPrizes: number;
    totalPendingPrizes: number;
    totalDiscrepancy: number;
    netGameResult: number;
  };
  cashierSummary: {
    note: string;
    recharges: { count: number; totalAmount: number };
    withdrawalsReservedInPeriod: { count: number; totalAmount: number };
    withdrawalsCurrentlyPending: { count: number; totalAmount: number };
    withdrawalsPaid: { count: number; totalAmount: number };
    withdrawalsCancelled: { count: number; totalAmount: number };
    correctionsAdd: { count: number; totalAmount: number };
    correctionsSubtract: { count: number; totalAmount: number };
    playerCustodyTotals: {
      playersCount: number;
      totalAvailableBalance: number;
      totalReservedBalance: number;
    };
  };
  rounds: AdminRoundOperationsSummaryItem[];
}

export interface AdminReconciliationTicketItem {
  id: string;
  ticketCode: string;
  playerPublicId: string;
  playerDisplayName: string;
  playerStatus: UserStatus;
  chosenNumber: number;
  amount: number;
  multiplier: number;
  possiblePayout: number;
  status: TicketStatus;
  statusLabel: string;
  isWinningNumber: boolean;
  expectedPayout: number;
  creditedPayout: number;
  betMovementAmount: number;
  prizeMovementAmount: number;
  payoutReference: string | null;
  acceptedAt: string;
  resolvedAt: string | null;
  discrepancyAmount: number;
  explainsDifference: boolean;
  differenceReason: string | null;
}

export interface AdminRoundReconciliationDetailResponse {
  serverTime: string;
  round: PublicRoundInfo & {
    operationDay: string;
    totalTickets: number;
    totalWagered: number;
    betMovementsAmount: number;
    winningTicketsCount: number;
    losingTicketsCount: number;
    pendingTicketsCount: number;
    expectedTotalPayout: number;
    creditedTotalPayout: number;
    pendingPayoutAmount: number;
    discrepancyAmount: number;
    netRoundGameResult: number;
    hasDiscrepancy: boolean;
  };
  discrepancyTicketsCount: number;
  discrepancyTickets: AdminReconciliationTicketItem[];
  tickets: AdminReconciliationTicketItem[];
}

export class ApiError extends Error {
  status: number;
  fieldErrors?: Record<string, string>;
  code?: string;

  constructor(
    message: string,
    status: number,
    fieldErrors?: Record<string, string>,
    code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.code = code;
  }
}

let inMemoryCsrfToken: string | null = null;

export function setInMemoryCsrfToken(token: string | null) {
  inMemoryCsrfToken = token;
}

// Micro-caché en memoria y deduplicación de peticiones GET en vuelo para ahorrar datos móviles
const inFlightGetRequests = new Map<string, Promise<any>>();
const getCache = new Map<string, { data: any; expiresAt: number }>();

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isGet = method === 'GET';

  // Si es lectura GET y se consultó hace menos de 1200ms, reutilizar sin consumir datos
  if (isGet) {
    const cached = getCache.get(endpoint);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.data as T;
    }
    // Si ya existe una petición idéntica en vuelo, compartir la misma promesa
    if (inFlightGetRequests.has(endpoint)) {
      return inFlightGetRequests.get(endpoint) as Promise<T>;
    }
  }

  const performFetch = async (isRetry = false): Promise<T> => {
    const headers = new Headers(options.headers || {});
    headers.set('Accept', 'application/json');
    headers.set('X-Requested-With', 'bolita-web');

    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    if (inMemoryCsrfToken) {
      headers.set('X-CSRF-Token', inMemoryCsrfToken);
    }

    let response: Response;
    try {
      response = await fetch(`${APP_CONFIG.apiBaseUrl}${endpoint}`, {
        ...options,
        headers,
        credentials: 'include',
        cache: 'no-store',
      });
    } catch {
      // Si la conexión móvil tuvo un micro-corte en lectura GET, reintentar una vez tras 600ms
      if (isGet && !isRetry) {
        await new Promise((r) => setTimeout(r, 600));
        return performFetch(true);
      }
      throw new ApiError(
        'No se pudo conectar con el servidor. Verifica tu conexión a internet.',
        0,
        undefined,
        'NETWORK_ERROR',
      );
    }

    let data: any = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      data = await response.json().catch(() => null);
    }

    if (!response.ok) {
      const message =
        data?.message ||
        (response.status === 429
          ? 'Demasiados intentos seguidos. Espera un minuto antes de volver a intentar.'
          : 'Ocurrió un error al procesar la solicitud.');
      throw new ApiError(
        Array.isArray(message) ? message[0] : message,
        response.status,
        data?.fieldErrors,
        data?.code,
      );
    }

    if (isGet) {
      getCache.set(endpoint, { data, expiresAt: Date.now() + 1200 });
    }

    return data as T;
  };

  if (isGet) {
    const promise = performFetch().finally(() => {
      inFlightGetRequests.delete(endpoint);
    });
    inFlightGetRequests.set(endpoint, promise);
    return promise;
  }

  return performFetch();
}

// ==========================================
// P2P Transfers & Notifications Interfaces & API
// ==========================================

export type NotificationType =
  | 'TRANSFER_RECEIVED'
  | 'TRANSFER_SENT'
  | 'RECHARGE_APPROVED'
  | 'WITHDRAWAL_PAID'
  | 'PRIZE_WON'
  | 'WELCOME_BONUS'
  | 'REFERRAL_BONUS'
  | 'SYSTEM';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  amount: number | null;
  read: boolean;
  linkUrl: string | null;
  createdAt: string;
}

export interface NotificationsResponse {
  unreadCount: number;
  notifications: NotificationItem[];
}

export interface SearchRecipientResponse {
  found: boolean;
  recipient?: {
    id: string;
    publicId: string;
    username: string;
    displayName: string;
  };
  message?: string;
}

export interface SendTransferInput {
  recipientPublicId: string;
  amount: number;
  message?: string;
  idempotencyKey?: string;
}

export interface SendTransferResponse {
  success: boolean;
  transfer: {
    id: string;
    amount: number;
    recipientDisplayName: string;
    recipientPublicId: string;
    message: string | null;
    createdAt: string;
    newBalance: number;
  };
}

export interface CoinTransferHistoryItem {
  id: string;
  amount: number;
  message: string | null;
  createdAt: string;
  otherParty: {
    id: string;
    publicId: string;
    displayName: string;
    username: string;
  };
}

export interface MyTransfersResponse {
  sent: CoinTransferHistoryItem[];
  received: CoinTransferHistoryItem[];
}

export interface AdminCoinTransferItem {
  id: string;
  amount: number;
  message: string | null;
  createdAt: string;
  sender: {
    displayName: string;
    publicId: string;
    balance: number;
  };
  recipient: {
    displayName: string;
    publicId: string;
    balance: number;
  };
}

export interface AdminTransfersResponse {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  stats: {
    totalAmountAllTime: number;
    totalTransfersAllTime: number;
    totalAmountToday: number;
    totalTransfersToday: number;
  };
  transfers: AdminCoinTransferItem[];
}

export async function searchTransferRecipient(publicId: string): Promise<SearchRecipientResponse> {
  return apiRequest<SearchRecipientResponse>(`/transfers/search-recipient?publicId=${encodeURIComponent(publicId)}`);
}

export async function sendCoinTransfer(input: SendTransferInput): Promise<SendTransferResponse> {
  return apiRequest<SendTransferResponse>('/transfers/send', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getMyTransfers(): Promise<MyTransfersResponse> {
  return apiRequest<MyTransfersResponse>('/transfers/my-history');
}

export async function getNotifications(): Promise<NotificationsResponse> {
  return apiRequest<NotificationsResponse>('/notifications');
}

export async function markAllNotificationsRead(): Promise<{ success: boolean; markedCount: number }> {
  return apiRequest<{ success: boolean; markedCount: number }>('/notifications/read-all', {
    method: 'POST',
  });
}

export async function markNotificationRead(id: string): Promise<{ success: boolean }> {
  return apiRequest<{ success: boolean }>(`/notifications/${id}/read`, {
    method: 'PATCH',
  });
}

export async function getAdminTransfers(params?: {
  page?: number;
  pageSize?: number;
  search?: string;
}): Promise<AdminTransfersResponse> {
  const query = new URLSearchParams();
  if (params?.page) query.set('page', String(params.page));
  if (params?.pageSize) query.set('pageSize', String(params.pageSize));
  if (params?.search) query.set('search', params.search);
  const qStr = query.toString();
  return apiRequest<AdminTransfersResponse>(`/admin/transfers${qStr ? `?${qStr}` : ''}`);
}

export interface AdminNumberLimitItem {
  number: number;
  limit: number;
  isCustom: boolean;
  currentWagered: number;
  ticketsCount: number;
  remaining: number | null;
  percent: number;
  isReached: boolean;
}

export interface AdminNumberLimitsResponse {
  activeRoundCode: string | null;
  defaultLimit: number;
  customLimits: Record<string, number>;
  totalCustomLimits: number;
  saturatedCount: number;
  items: AdminNumberLimitItem[];
}

export interface SetNumberLimitsInput {
  defaultLimit?: number;
  number?: number;
  limit?: number;
  customLimits?: Record<number, number>;
  clearAll?: boolean;
}

export async function getAdminNumberLimits(roundPublicId?: string): Promise<AdminNumberLimitsResponse> {
  const query = roundPublicId ? `?roundPublicId=${encodeURIComponent(roundPublicId)}` : '';
  return apiRequest<AdminNumberLimitsResponse>(`/admin/number-limits${query}`);
}

export async function setAdminNumberLimits(input: SetNumberLimitsInput): Promise<{
  message: string;
  defaultLimit: number;
  customLimits: Record<string, number>;
}> {
  return apiRequest('/admin/number-limits', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateAdminPlayerStatus(
  publicId: string,
  input: { status: 'ACTIVO' | 'BLOQUEADO'; reason?: string },
): Promise<{ player: any }> {
  return apiRequest<{ player: any }>(
    `/admin/players/${encodeURIComponent(publicId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}
