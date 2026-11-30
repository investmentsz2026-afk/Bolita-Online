import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Clock,
  Coins,
  Eye,
  History,
  Loader2,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Sliders,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AdminOperationsSummaryResponse,
  AdminPlayersResponse,
  AdminRoundReconciliationDetailResponse,
  AdminRoundSummaryResponse,
  AdminTransfersResponse,
  AdminNumberLimitItem,
  AdminNumberLimitsResponse,
  getAdminNumberLimits,
  setAdminNumberLimits,
  ApiError,
  apiRequest,
  CashierLookupResponse,
  getAdminTransfers,
  PendingWithdrawalSummary,
  StaffAccessResponse,
  StaffMemberItem,
  StaffMovementItem,
  updateAdminPlayerStatus,
} from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  formatDateTime,
  formatShortDate,
  generateIdempotencyKey,
} from '../lib/utils';
import { BrandLogo } from '../components/BrandLogo';
import { CopyPlayerIdButton } from '../components/CopyPlayerIdButton';
import {
  RoundVerificationTarget,
  RoundVerifierDialog,
} from '../components/RoundVerifierDialog';
import { Button } from '../components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../components/ui/Dialog';
import { Input } from '../components/ui/Input';
import { Pagination } from '../components/ui/Pagination';

type AdminTabKey =
  | 'CAJA'
  | 'CONCILIACION'
  | 'RONDA'
  | 'LIMITES'
  | 'RETIROS'
  | 'HISTORIAL'
  | 'TRANSFERENCIAS'
  | 'DIRECTORIO'
  | 'PERSONAL';

type CashierOperationMode = 'RECARGA' | 'RESERVAR_RETIRO' | 'CORRECCION';

export const AdminPanelPage: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<AdminTabKey>('CAJA');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [staffInfo, setStaffInfo] = useState<StaffAccessResponse | null>(null);
  const [envDatabaseName, setEnvDatabaseName] = useState<string | null>(null);
  const [isLoadingAccess, setIsLoadingAccess] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  // --- Estado de CAJA ---
  const [lookupInput, setLookupInput] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [cashierTarget, setCashierTarget] =
    useState<CashierLookupResponse | null>(null);
  const [opMode, setOpMode] = useState<CashierOperationMode>('RECARGA');
  const [amountInput, setAmountInput] = useState('');
  const [referenceInput, setReferenceInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');
  const [correctionDirection, setCorrectionDirection] = useState<
    'AGREGAR' | 'QUITAR'
  >('AGREGAR');
  const [internalNoteInput, setInternalNoteInput] = useState('');
  const [activeIdempotencyKey, setActiveIdempotencyKey] = useState<string>(() =>
    generateIdempotencyKey('caja'),
  );
  const [showConfirmStep, setShowConfirmStep] = useState(false);
  const [isSubmittingOp, setIsSubmittingOp] = useState(false);
  const [opFieldError, setOpFieldError] = useState<string | null>(null);
  const [networkRecoveryKey, setNetworkRecoveryKey] = useState<string | null>(
    null,
  );
  const [lastCompletedSummary, setLastCompletedSummary] = useState<{
    title: string;
    publicId: string;
    amount: number;
    balanceAfter: number;
    reservedAfter: number;
    reference: string;
  } | null>(null);

  // --- Estado de RETIROS PENDIENTES ---
  const [withdrawalsFilter, setWithdrawalsFilter] = useState<
    'PENDIENTE' | 'PAGADO' | 'CANCELADO'
  >('PENDIENTE');
  const [withdrawalsList, setWithdrawalsList] = useState<
    PendingWithdrawalSummary[]
  >([]);
  const [isLoadingWithdrawals, setIsLoadingWithdrawals] = useState(false);
  const [resolvingWithdrawal, setResolvingWithdrawal] = useState<{
    withdrawal: PendingWithdrawalSummary;
    action: 'PAGAR' | 'CANCELAR';
    referenceOrReason: string;
    internalNote: string;
    idempotencyKey: string;
  } | null>(null);
  const [isSubmittingResolution, setIsSubmittingResolution] = useState(false);

  // --- Estado de HISTORIAL DE MOVIMIENTOS ---
  const [movementsList, setMovementsList] = useState<StaffMovementItem[]>([]);
  const [movementsFilterId, setMovementsFilterId] = useState('');
  const [isLoadingMovements, setIsLoadingMovements] = useState(false);

  // --- Estado de DIRECTORIO ---
  const [directory, setDirectory] = useState<AdminPlayersResponse | null>(null);
  const [dirSearchInput, setDirSearchInput] = useState('');
  const [dirAppliedSearch, setDirAppliedSearch] = useState('');
  const [dirPage, setDirPage] = useState(1);
  const [isLoadingDirectory, setIsLoadingDirectory] = useState(false);
  const [selectedPlayerDetail, setSelectedPlayerDetail] = useState<
    AdminPlayersResponse['players'][number] | null
  >(null);
  const [playerBlockReason, setPlayerBlockReason] = useState<string>('');
  const [isUpdatingPlayerStatus, setIsUpdatingPlayerStatus] = useState<boolean>(false);

  // --- Estado de GESTIÓN DE PERSONAL ---
  const [staffList, setStaffList] = useState<StaffMemberItem[]>([]);
  const [isLoadingStaff, setIsLoadingStaff] = useState(false);
  const [showCreateStaffForm, setShowCreateStaffForm] = useState<boolean>(false);

  // --- Estado de RONDA / MESA (Solo lectura para ADMINISTRADOR) ---
  const [roundSummary, setRoundSummary] =
    useState<AdminRoundSummaryResponse | null>(null);
  const [selectedRoundCodeFilter, setSelectedRoundCodeFilter] =
    useState<string>('');
  const [showOnlyWageredNumbers, setShowOnlyWageredNumbers] =
    useState<boolean>(false);
  const [isLoadingRoundSummary, setIsLoadingRoundSummary] =
    useState<boolean>(false);
  const [adminVerifierTarget, setAdminVerifierTarget] =
    useState<RoundVerificationTarget | null>(null);
  const [adminVerifierOpen, setAdminVerifierOpen] = useState<boolean>(false);
  const [exposureLimitInput, setExposureLimitInput] = useState<string>('');
  const [isUpdatingExposureLimit, setIsUpdatingExposureLimit] =
    useState<boolean>(false);
  const [isUpdatingOpsToggle, setIsUpdatingOpsToggle] =
    useState<boolean>(false);

  // --- Estado de OPERACIÓN Y CONCILIACIÓN PARA EDY (Fase 5 · exclusivo ADMINISTRADOR) ---
  const [opsSummary, setOpsSummary] =
    useState<AdminOperationsSummaryResponse | null>(null);
  const [opsDateFilter, setOpsDateFilter] = useState<string>('ALL');
  const [isLoadingOpsSummary, setIsLoadingOpsSummary] =
    useState<boolean>(false);
  const [reconciliationDetail, setReconciliationDetail] =
    useState<AdminRoundReconciliationDetailResponse | null>(null);
  const [reconciliationDialogOpen, setReconciliationDialogOpen] =
    useState<boolean>(false);
  const [isLoadingReconciliationDetail, setIsLoadingReconciliationDetail] =
    useState<boolean>(false);
  const [showOnlyDiscrepantTicketsInModal, setShowOnlyDiscrepantTicketsInModal] =
    useState<boolean>(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<
    'MODERADOR' | 'ADMINISTRADOR'
  >('MODERADOR');
  const [newStaffLimit, setNewStaffLimit] = useState('10000');
  const [confirmAdminGrant, setConfirmAdminGrant] = useState(false);
  const [isCreatingStaff, setIsCreatingStaff] = useState(false);
  const [editingLimitMap, setEditingLimitMap] = useState<
    Record<string, string>
  >({});

  // --- Estado de TRANSFERENCIAS P2P ENTRE JUGADORES ---
  const [transfersData, setTransfersData] =
    useState<AdminTransfersResponse | null>(null);
  const [isLoadingTransfers, setIsLoadingTransfers] = useState<boolean>(false);
  const [transfersPage, setTransfersPage] = useState<number>(1);
  const [transfersSearchInput, setTransfersSearchInput] = useState<string>('');
  const [transfersAppliedSearch, setTransfersAppliedSearch] =
    useState<string>('');

  // --- Estados y constantes de Paginación para Admin ---
  const [opsRoundsPage, setOpsRoundsPage] = useState<number>(1);
  const [adminMovementsPage, setAdminMovementsPage] = useState<number>(1);
  const [withdrawalsPage, setWithdrawalsPage] = useState<number>(1);
  const [adminStaffPage, setAdminStaffPage] = useState<number>(1);

  const OPS_ROUNDS_PAGE_SIZE = 6;
  const ADMIN_MOVEMENTS_PAGE_SIZE = 10;
  const WITHDRAWALS_PAGE_SIZE = 8;
  const TRANSFERS_PAGE_SIZE = 8;
  const PLAYERS_PAGE_SIZE = 10;
  const STAFF_PAGE_SIZE = 8;

  const paginatedOpsRounds = useMemo<AdminOperationsSummaryResponse['rounds']>(() => {
    if (!opsSummary?.rounds) return [];
    const start = (opsRoundsPage - 1) * OPS_ROUNDS_PAGE_SIZE;
    return opsSummary.rounds.slice(start, start + OPS_ROUNDS_PAGE_SIZE);
  }, [opsSummary?.rounds, opsRoundsPage]);

  const paginatedAdminMovements = useMemo<StaffMovementItem[]>(() => {
    const start = (adminMovementsPage - 1) * ADMIN_MOVEMENTS_PAGE_SIZE;
    return movementsList.slice(start, start + ADMIN_MOVEMENTS_PAGE_SIZE);
  }, [movementsList, adminMovementsPage]);

  const paginatedWithdrawals = useMemo<PendingWithdrawalSummary[]>(() => {
    const start = (withdrawalsPage - 1) * WITHDRAWALS_PAGE_SIZE;
    return withdrawalsList.slice(start, start + WITHDRAWALS_PAGE_SIZE);
  }, [withdrawalsList, withdrawalsPage]);

  const paginatedTransfers = useMemo<NonNullable<AdminTransfersResponse['transfers']>>(() => {
    if (!transfersData?.transfers) return [];
    const start = (transfersPage - 1) * TRANSFERS_PAGE_SIZE;
    return transfersData.transfers.slice(start, start + TRANSFERS_PAGE_SIZE);
  }, [transfersData?.transfers, transfersPage]);

  const paginatedPlayers = useMemo<NonNullable<AdminPlayersResponse['players']>>(() => {
    if (!directory?.players) return [];
    const start = (dirPage - 1) * PLAYERS_PAGE_SIZE;
    return directory.players.slice(start, start + PLAYERS_PAGE_SIZE);
  }, [directory?.players, dirPage]);

  const paginatedStaff = useMemo<StaffMemberItem[]>(() => {
    const start = (adminStaffPage - 1) * STAFF_PAGE_SIZE;
    return staffList.slice(start, start + STAFF_PAGE_SIZE);
  }, [staffList, adminStaffPage]);

  // --- Estado de LÍMITES POR NÚMERO ---
  const [numberLimitsData, setNumberLimitsData] =
    useState<AdminNumberLimitsResponse | null>(null);
  const [isLoadingNumberLimits, setIsLoadingNumberLimits] =
    useState<boolean>(false);
  const [isSavingNumberLimits, setIsSavingNumberLimits] =
    useState<boolean>(false);
  const [defaultLimitInput, setDefaultLimitInput] = useState<string>('');
  const [specificNumberInput, setSpecificNumberInput] = useState<string>('85');
  const [specificLimitInput, setSpecificLimitInput] = useState<string>('500');
  const [limitsSearchFilter, setLimitsSearchFilter] = useState<string>('');
  const [limitsStatusFilter, setLimitsStatusFilter] = useState<
    'TODOS' | 'CON_LIMITE' | 'SATURADOS' | 'CON_APUESTAS'
  >('TODOS');

  const loadStaffAccess = useCallback(async () => {
    setIsLoadingAccess(true);
    setGlobalError(null);
    try {
      const [info, tableStatus] = await Promise.all([
        apiRequest<StaffAccessResponse>('/admin/staff-access', {
          method: 'GET',
        }),
        apiRequest<{ environment?: { databaseName?: string } }>(
          '/table/status',
          { method: 'GET' },
        ).catch(() => null),
      ]);
      setStaffInfo(info);
      if (tableStatus?.environment?.databaseName) {
        setEnvDatabaseName(tableStatus.environment.databaseName);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setAccessDenied(true);
        setGlobalError(
          err.message || 'Acceso denegado: no tienes permisos para este panel.',
        );
      } else if (err instanceof ApiError) {
        setGlobalError(err.message);
      } else {
        setGlobalError('No se pudo cargar la configuración del panel.');
      }
    } finally {
      setIsLoadingAccess(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    if (user.role === 'JUGADOR') {
      setAccessDenied(true);
      setIsLoadingAccess(false);
      return;
    }
    loadStaffAccess();
  }, [user, loadStaffAccess]);

  const loadWithdrawals = useCallback(async () => {
    if (user?.role !== 'ADMINISTRADOR') return;
    setIsLoadingWithdrawals(true);
    try {
      const data = await apiRequest<{
        withdrawals: PendingWithdrawalSummary[];
      }>(`/admin/withdrawals?status=${withdrawalsFilter}&page=1&pageSize=30`);
      setWithdrawalsList(data.withdrawals);
    } catch (err: any) {
      toast.error(err?.message || 'Error al cargar retiros.');
    } finally {
      setIsLoadingWithdrawals(false);
    }
  }, [user?.role, withdrawalsFilter]);

  const loadMovements = useCallback(async (publicIdFilter = '') => {
    setIsLoadingMovements(true);
    try {
      const params = new URLSearchParams({ page: '1', pageSize: '30' });
      if (publicIdFilter.trim()) {
        params.set('publicId', publicIdFilter.trim().toUpperCase());
      }
      const data = await apiRequest<{ movements: StaffMovementItem[] }>(
        `/admin/movements?${params.toString()}`,
      );
      setMovementsList(data.movements);
    } catch (err: any) {
      toast.error(err?.message || 'Error al cargar movimientos.');
    } finally {
      setIsLoadingMovements(false);
    }
  }, []);

  const loadAdminTransfers = useCallback(
    async (targetPage: number, search: string) => {
      setIsLoadingTransfers(true);
      try {
        const data = await getAdminTransfers({
          page: targetPage,
          pageSize: 20,
          search: search.trim() || undefined,
        });
        setTransfersData(data);
      } catch (err: any) {
        toast.error(err?.message || 'Error al cargar transferencias.');
      } finally {
        setIsLoadingTransfers(false);
      }
    },
    [],
  );

  const loadDirectory = useCallback(
    async (targetPage: number, publicIdFilter: string) => {
      if (user?.role !== 'ADMINISTRADOR') return;
      setIsLoadingDirectory(true);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: '10',
        });
        if (publicIdFilter.trim()) {
          params.set('publicId', publicIdFilter.trim().toUpperCase());
        }
        const data = await apiRequest<AdminPlayersResponse>(
          `/admin/players?${params.toString()}`,
        );
        setDirectory(data);
      } catch (err: any) {
        toast.error(err?.message || 'Error al cargar directorio.');
      } finally {
        setIsLoadingDirectory(false);
      }
    },
    [user?.role],
  );

  const loadStaffMembers = useCallback(async () => {
    if (user?.role !== 'ADMINISTRADOR') return;
    setIsLoadingStaff(true);
    try {
      const data = await apiRequest<{ staff: StaffMemberItem[] }>(
        '/admin/staff',
      );
      setStaffList(data.staff);
      const limits: Record<string, string> = {};
      data.staff.forEach((s) => {
        limits[s.id] = String(s.dailyRechargeLimit);
      });
      setEditingLimitMap(limits);
    } catch (err: any) {
      toast.error(err?.message || 'Error al cargar personal.');
    } finally {
      setIsLoadingStaff(false);
    }
  }, [user?.role]);

  const loadRoundSummary = useCallback(
    async (roundCode?: string) => {
      if (user?.role !== 'ADMINISTRADOR') return;
      setIsLoadingRoundSummary(true);
      try {
        const query = roundCode?.trim()
          ? `?roundPublicId=${encodeURIComponent(roundCode.trim().toUpperCase())}`
          : '';
        const data = await apiRequest<AdminRoundSummaryResponse>(
          `/admin/round-summary${query}`,
          { method: 'GET' },
        );
        setRoundSummary(data);
      } catch (err: any) {
        toast.error(
          err?.message || 'Error al cargar el resumen de la ronda.',
        );
      } finally {
        setIsLoadingRoundSummary(false);
      }
    },
    [user?.role],
  );

  const loadOperationsSummary = useCallback(
    async (dateVal = 'ALL') => {
      if (user?.role !== 'ADMINISTRADOR') return;
      setIsLoadingOpsSummary(true);
      try {
        const query =
          dateVal && dateVal !== 'ALL'
            ? `?date=${encodeURIComponent(dateVal)}`
            : '';
        const data = await apiRequest<AdminOperationsSummaryResponse>(
          `/admin/operations-summary${query}`,
          { method: 'GET' },
        );
        setOpsSummary(data);
      } catch (err: any) {
        toast.error(
          err?.message ||
            'Error al cargar el panel de operación y conciliación.',
        );
      } finally {
        setIsLoadingOpsSummary(false);
      }
    },
    [user?.role],
  );

  const handleOpenRoundReconciliationDetail = useCallback(
    async (roundPublicCode: string, defaultOnlyDiscrepant = false) => {
      setReconciliationDialogOpen(true);
      setIsLoadingReconciliationDetail(true);
      setShowOnlyDiscrepantTicketsInModal(defaultOnlyDiscrepant);
      try {
        const data =
          await apiRequest<AdminRoundReconciliationDetailResponse>(
            `/admin/rounds/${encodeURIComponent(roundPublicCode)}/reconciliation`,
            { method: 'GET' },
          );
        setReconciliationDetail(data);
      } catch (err: any) {
        toast.error(
          err?.message ||
            'No se pudo cargar el detalle de conciliación de la ronda.',
        );
      } finally {
        setIsLoadingReconciliationDetail(false);
      }
    },
    [],
  );

  const handleUpdateExposureLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    const limitNum = parseInt(exposureLimitInput, 10);
    if (isNaN(limitNum) || limitNum < 0) {
      toast.error(
        'Introduce una cantidad válida en monedas (0 para sin límite de premio por número).',
      );
      return;
    }
    setIsUpdatingExposureLimit(true);
    try {
      const res = await apiRequest<{
        message: string;
        maxExposurePerNumber: number;
      }>('/admin/exposure-limit', {
        method: 'POST',
        body: JSON.stringify({ maxExposurePerNumber: limitNum }),
      });
      toast.success(res.message);
      setExposureLimitInput('');
      loadRoundSummary(selectedRoundCodeFilter);
    } catch (err: any) {
      toast.error(
        err?.message || 'Error al actualizar el límite de exposición.',
      );
    } finally {
      setIsUpdatingExposureLimit(false);
    }
  };

  const handleToggleRealOperations = async (targetState: boolean) => {
    setIsUpdatingOpsToggle(true);
    try {
      const res = await apiRequest<{
        message: string;
        realOperationsEnabled: boolean;
      }>('/admin/operations-toggle', {
        method: 'POST',
        body: JSON.stringify({ realOperationsEnabled: targetState }),
      });
      toast.success(res.message);
      loadRoundSummary(selectedRoundCodeFilter);
      loadOperationsSummary(opsDateFilter);
    } catch (err: any) {
      toast.error(
        err?.message || 'Error al actualizar el estado de operaciones.',
      );
    } finally {
      setIsUpdatingOpsToggle(false);
    }
  };

  const loadNumberLimits = useCallback(
    async (roundCode?: string) => {
      if (user?.role !== 'ADMINISTRADOR') return;
      setIsLoadingNumberLimits(true);
      try {
        const data = await getAdminNumberLimits(roundCode);
        setNumberLimitsData(data);
        if (data.defaultLimit > 0) {
          setDefaultLimitInput(String(data.defaultLimit));
        } else {
          setDefaultLimitInput('');
        }
      } catch (err: any) {
        toast.error(err?.message || 'Error al cargar los límites por número.');
      } finally {
        setIsLoadingNumberLimits(false);
      }
    },
    [user?.role],
  );

  const handleSaveSpecificNumberLimit = async () => {
    const num = parseInt(specificNumberInput, 10);
    const limit = specificLimitInput.trim() ? parseInt(specificLimitInput, 10) : 0;
    if (isNaN(num) || num < 1 || num > 100) {
      toast.error('Por favor ingresa un número válido del 1 al 100.');
      return;
    }
    if (limit < 0) {
      toast.error('El límite de monedas debe ser mayor o igual a 0.');
      return;
    }
    setIsSavingNumberLimits(true);
    try {
      const res = await setAdminNumberLimits({ number: num, limit });
      toast.success(res.message);
      await loadNumberLimits(selectedRoundCodeFilter);
    } catch (err: any) {
      toast.error(err?.message || 'Error al actualizar el límite del número.');
    } finally {
      setIsSavingNumberLimits(false);
    }
  };

  const handleRemoveSpecificNumberLimit = async (targetNum: number) => {
    setIsSavingNumberLimits(true);
    try {
      const res = await setAdminNumberLimits({ number: targetNum, limit: 0 });
      toast.success(res.message);
      await loadNumberLimits(selectedRoundCodeFilter);
    } catch (err: any) {
      toast.error(err?.message || 'Error al remover el límite.');
    } finally {
      setIsSavingNumberLimits(false);
    }
  };

  const handleSaveDefaultLimit = async () => {
    const defaultVal = defaultLimitInput.trim() ? parseInt(defaultLimitInput, 10) : 0;
    if (defaultVal < 0) {
      toast.error('El límite general debe ser un número entero mayor o igual a 0.');
      return;
    }
    setIsSavingNumberLimits(true);
    try {
      const res = await setAdminNumberLimits({ defaultLimit: defaultVal });
      toast.success(res.message);
      await loadNumberLimits(selectedRoundCodeFilter);
    } catch (err: any) {
      toast.error(err?.message || 'Error al actualizar el límite general por defecto.');
    } finally {
      setIsSavingNumberLimits(false);
    }
  };

  const handleClearAllNumberLimits = async () => {
    if (!window.confirm('¿Confirmas que deseas eliminar todos los límites específicos y el límite general?')) {
      return;
    }
    setIsSavingNumberLimits(true);
    try {
      const res = await setAdminNumberLimits({ clearAll: true });
      toast.success(res.message);
      setDefaultLimitInput('');
      await loadNumberLimits(selectedRoundCodeFilter);
    } catch (err: any) {
      toast.error(err?.message || 'Error al limpiar todos los límites.');
    } finally {
      setIsSavingNumberLimits(false);
    }
  };

  useEffect(() => {
    if (!staffInfo) return;
    if (activeTab === 'CONCILIACION') loadOperationsSummary(opsDateFilter);
    if (activeTab === 'RONDA') loadRoundSummary(selectedRoundCodeFilter);
    if (activeTab === 'LIMITES') loadNumberLimits(selectedRoundCodeFilter);
    if (activeTab === 'RETIROS') loadWithdrawals();
    if (activeTab === 'HISTORIAL') loadMovements(movementsFilterId);
    if (activeTab === 'TRANSFERENCIAS')
      loadAdminTransfers(transfersPage, transfersAppliedSearch);
    if (activeTab === 'DIRECTORIO') loadDirectory(dirPage, dirAppliedSearch);
    if (activeTab === 'PERSONAL') loadStaffMembers();
  }, [
    activeTab,
    staffInfo,
    loadOperationsSummary,
    opsDateFilter,
    loadRoundSummary,
    selectedRoundCodeFilter,
    loadNumberLimits,
    loadWithdrawals,
    loadMovements,
    loadAdminTransfers,
    transfersPage,
    transfersAppliedSearch,
    loadDirectory,
    loadStaffMembers,
    dirPage,
    dirAppliedSearch,
  ]);

  const resetOperationForm = (keepTarget = true) => {
    setAmountInput('');
    setReferenceInput('');
    setReasonInput('');
    setInternalNoteInput('');
    setShowConfirmStep(false);
    setOpFieldError(null);
    setNetworkRecoveryKey(null);
    setActiveIdempotencyKey(generateIdempotencyKey('caja'));
    if (!keepTarget) {
      setCashierTarget(null);
    }
  };

  const handleLookupPlayer = async (
    e?: React.FormEvent,
    explicitId?: string,
    preserveSummary = false,
  ) => {
    if (e) e.preventDefault();
    const targetId = (explicitId ?? lookupInput).trim().toUpperCase();
    if (!targetId) {
      setOpFieldError('Ingresa el ID público exacto del jugador (ej. BL-7K4M9Q).');
      return;
    }

    setIsLookingUp(true);
    setOpFieldError(null);
    if (!preserveSummary) {
      setLastCompletedSummary(null);
    }
    try {
      const data = await apiRequest<CashierLookupResponse>(
        `/admin/cashier/player/${encodeURIComponent(targetId)}`,
      );
      setCashierTarget(data);
      setLookupInput(data.player.publicId);
      setShowConfirmStep(false);
      setActiveIdempotencyKey(generateIdempotencyKey('caja'));
    } catch (err: any) {
      setCashierTarget(null);
      setOpFieldError(
        err?.message || `No se encontró al jugador con ID «${targetId}».`,
      );
    } finally {
      setIsLookingUp(false);
    }
  };

  const handlePrepareConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    setOpFieldError(null);

    if (!cashierTarget) return;

    const cleanAmount = amountInput.trim();
    if (!/^\d+$/.test(cleanAmount)) {
      setOpFieldError(
        'La cantidad debe ser un número entero positivo sin decimales.',
      );
      return;
    }

    const numericAmount = Number(cleanAmount);
    if (!Number.isInteger(numericAmount) || numericAmount <= 0) {
      setOpFieldError('La cantidad debe ser un entero mayor a 0.');
      return;
    }
    if (numericAmount > 1_000_000) {
      setOpFieldError('La cantidad no puede superar 1,000,000 de monedas.');
      return;
    }

    if (opMode === 'RECARGA') {
      if (referenceInput.trim().length < 3) {
        setOpFieldError(
          'Ingresa la referencia o número de comprobante de la recarga (mínimo 3 caracteres).',
        );
        return;
      }
      if (
        staffInfo?.role === 'MODERADOR' &&
        staffInfo.quota &&
        numericAmount > staffInfo.quota.remainingToday
      ) {
        setOpFieldError(
          `Esta recarga (${numericAmount}) supera tu cupo diario restante (${staffInfo.quota.remainingToday} monedas disponibles hoy).`,
        );
        return;
      }
    }

    if (opMode === 'RESERVAR_RETIRO') {
      if (numericAmount > cashierTarget.player.balance) {
        setOpFieldError(
          `El jugador solo tiene ${cashierTarget.player.balance} monedas disponibles. No se pueden reservar ${numericAmount}.`,
        );
        return;
      }
    }

    if (opMode === 'CORRECCION') {
      if (reasonInput.trim().length < 5) {
        setOpFieldError(
          'El motivo de la corrección es obligatorio (mínimo 5 caracteres).',
        );
        return;
      }
      if (
        correctionDirection === 'QUITAR' &&
        numericAmount > cashierTarget.player.balance
      ) {
        setOpFieldError(
          `No puedes descontar ${numericAmount} monedas: el jugador tiene ${cashierTarget.player.balance} disponibles y un ajuste nunca puede dejar saldo negativo ni tocar monedas reservadas.`,
        );
        return;
      }
    }

    setShowConfirmStep(true);
  };

  const handleCheckRecoveryStatus = async () => {
    if (!networkRecoveryKey) return;
    setIsSubmittingOp(true);
    try {
      const statusData = await apiRequest<{
        found: boolean;
        movement?: StaffMovementItem;
        player?: {
          publicId: string;
          balance: number;
          reservedBalance: number;
        };
      }>(`/admin/cashier/operations/${encodeURIComponent(networkRecoveryKey)}`);

      if (statusData.found && statusData.movement && statusData.player) {
        toast.success(
          'La operación sí se había procesado en el servidor. Mostrando resultado real.',
        );
        setLastCompletedSummary({
          title: statusData.movement.concept,
          publicId: statusData.player.publicId,
          amount: statusData.movement.amount,
          balanceAfter: statusData.player.balance,
          reservedAfter: statusData.player.reservedBalance,
          reference: statusData.movement.reference,
        });
        resetOperationForm(true);
        await handleLookupPlayer(undefined, statusData.player.publicId, true);
        await loadStaffAccess();
      } else {
        toast.info(
          'La operación no se había registrado aún. Ya puedes confirmar el envío nuevamente.',
        );
        setNetworkRecoveryKey(null);
      }
    } catch (err: any) {
      toast.error(
        err?.message || 'Sigue sin conexión. Revisa tu red e intenta de nuevo.',
      );
    } finally {
      setIsSubmittingOp(false);
    }
  };

  const handleConfirmOperation = async () => {
    if (!cashierTarget || isSubmittingOp) return;

    const numericAmount = Number(amountInput.trim());
    setIsSubmittingOp(true);
    setOpFieldError(null);

    try {
      if (opMode === 'RECARGA') {
        const res = await apiRequest<{
          movement: StaffMovementItem;
          player: {
            publicId: string;
            balance: number;
            reservedBalance: number;
          };
        }>('/admin/cashier/recharges', {
          method: 'POST',
          body: JSON.stringify({
            publicId: cashierTarget.player.publicId,
            amount: numericAmount,
            reference: referenceInput.trim(),
            internalNote: internalNoteInput.trim() || undefined,
            idempotencyKey: activeIdempotencyKey,
          }),
        });

        toast.success(
          `Recarga de ${numericAmount} monedas acreditada a ${res.player.publicId}`,
        );
        setLastCompletedSummary({
          title: 'Recarga acreditada con éxito',
          publicId: res.player.publicId,
          amount: numericAmount,
          balanceAfter: res.player.balance,
          reservedAfter: res.player.reservedBalance,
          reference: res.movement.reference,
        });
      } else if (opMode === 'RESERVAR_RETIRO') {
        const res = await apiRequest<{
          movement: StaffMovementItem;
          player: {
            publicId: string;
            balance: number;
            reservedBalance: number;
          };
        }>('/admin/cashier/withdrawals/reserve', {
          method: 'POST',
          body: JSON.stringify({
            publicId: cashierTarget.player.publicId,
            amount: numericAmount,
            requestReference: referenceInput.trim() || undefined,
            internalNote: internalNoteInput.trim() || undefined,
            idempotencyKey: activeIdempotencyKey,
          }),
        });

        toast.success(
          `Retiro de ${numericAmount} monedas reservado para ${res.player.publicId}`,
        );
        setLastCompletedSummary({
          title: 'Retiro reservado (pendiente de pago)',
          publicId: res.player.publicId,
          amount: numericAmount,
          balanceAfter: res.player.balance,
          reservedAfter: res.player.reservedBalance,
          reference: res.movement.reference,
        });
      } else if (opMode === 'CORRECCION') {
        const res = await apiRequest<{
          movement: StaffMovementItem;
          player: {
            publicId: string;
            balance: number;
            reservedBalance: number;
          };
        }>('/admin/cashier/corrections', {
          method: 'POST',
          body: JSON.stringify({
            publicId: cashierTarget.player.publicId,
            direction: correctionDirection,
            amount: numericAmount,
            reason: reasonInput.trim(),
            reference: referenceInput.trim() || undefined,
            internalNote: internalNoteInput.trim() || undefined,
            idempotencyKey: activeIdempotencyKey,
          }),
        });

        toast.success(
          `Corrección aplicada a ${res.player.publicId}. Nuevo disponible: ${res.player.balance}`,
        );
        setLastCompletedSummary({
          title: `Corrección (${correctionDirection}) aplicada`,
          publicId: res.player.publicId,
          amount: numericAmount,
          balanceAfter: res.player.balance,
          reservedAfter: res.player.reservedBalance,
          reference: res.movement.reference,
        });
      }

      const targetId = cashierTarget.player.publicId;
      resetOperationForm(true);
      await handleLookupPlayer(undefined, targetId, true);
      await loadStaffAccess();
    } catch (err: any) {
      if (err instanceof ApiError && err.code === 'NETWORK_ERROR') {
        setNetworkRecoveryKey(activeIdempotencyKey);
        setOpFieldError(
          'Se perdió la conexión al confirmar. Antes de reintentar, verifica el estado de la operación para no duplicarla.',
        );
      } else {
        setOpFieldError(
          err?.message || 'No se pudo completar la operación en caja.',
        );
      }
    } finally {
      setIsSubmittingOp(false);
    }
  };

  const handleResolveWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingWithdrawal || isSubmittingResolution) return;

    const { withdrawal, action, referenceOrReason, internalNote, idempotencyKey } =
      resolvingWithdrawal;

    if (referenceOrReason.trim().length < 3) {
      toast.error(
        action === 'PAGAR'
          ? 'Ingresa la referencia del pago o transferencia realizada.'
          : 'Ingresa el motivo de cancelación del retiro.',
      );
      return;
    }

    setIsSubmittingResolution(true);
    try {
      if (action === 'PAGAR') {
        await apiRequest(`/admin/cashier/withdrawals/${withdrawal.id}/pay`, {
          method: 'POST',
          body: JSON.stringify({
            paymentReference: referenceOrReason.trim(),
            internalNote: internalNote.trim() || undefined,
            idempotencyKey,
          }),
        });
        toast.success(
          `Retiro de ${withdrawal.amount} monedas marcado como PAGADO.`,
        );
      } else {
        await apiRequest(`/admin/cashier/withdrawals/${withdrawal.id}/cancel`, {
          method: 'POST',
          body: JSON.stringify({
            cancelReason: referenceOrReason.trim(),
            internalNote: internalNote.trim() || undefined,
            idempotencyKey,
          }),
        });
        toast.success(
          `Retiro cancelado. Se devolvieron ${withdrawal.amount} monedas al saldo disponible del jugador.`,
        );
      }

      setResolvingWithdrawal(null);
      await loadWithdrawals();
      if (cashierTarget) {
        await handleLookupPlayer(undefined, cashierTarget.player.publicId, true);
      }
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo actualizar el retiro.');
    } finally {
      setIsSubmittingResolution(false);
    }
  };

  const handleTogglePlayerStatus = async (
    publicId: string,
    currentStatus: 'ACTIVO' | 'BLOQUEADO',
    customReason?: string,
  ) => {
    const nextStatus = currentStatus === 'ACTIVO' ? 'BLOQUEADO' : 'ACTIVO';
    setIsUpdatingPlayerStatus(true);
    try {
      await apiRequest(`/admin/players/${encodeURIComponent(publicId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          reason:
            customReason?.trim() ||
            (nextStatus === 'BLOQUEADO'
              ? 'Suspensión de cuenta desde panel administrativo'
              : 'Reactivación desde panel administrativo'),
        }),
      });
      toast.success(
        nextStatus === 'BLOQUEADO'
          ? `Cuenta ${publicId} suspendida con éxito. Se cerraron sus sesiones y no podrá ingresar a la app.`
          : `Cuenta ${publicId} reactivada con éxito. Ya puede volver a ingresar.`,
      );
      if (selectedPlayerDetail && selectedPlayerDetail.publicId === publicId) {
        setSelectedPlayerDetail({
          ...selectedPlayerDetail,
          status: nextStatus as any,
        });
      }
      if (cashierTarget?.player.publicId === publicId) {
        await handleLookupPlayer(undefined, publicId, true);
      }
      if (activeTab === 'DIRECTORIO') {
        await loadDirectory(dirPage, dirAppliedSearch);
      }
      setPlayerBlockReason('');
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo cambiar el estado del jugador.');
    } finally {
      setIsUpdatingPlayerStatus(false);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreatingStaff) return;

    const parsedLimit =
      newStaffRole === 'MODERADOR' ? Number(newStaffLimit.trim() || '0') : 0;
    if (
      newStaffRole === 'MODERADOR' &&
      (!Number.isInteger(parsedLimit) || parsedLimit < 0)
    ) {
      toast.error('El límite diario del moderador debe ser un entero >= 0.');
      return;
    }

    if (newStaffRole === 'ADMINISTRADOR' && !confirmAdminGrant) {
      toast.error(
        'Debes marcar la confirmación explícita para otorgar el rol ADMINISTRADOR.',
      );
      return;
    }

    setIsCreatingStaff(true);
    try {
      const res = await apiRequest<{ staffMember: StaffMemberItem }>(
        '/admin/staff',
        {
          method: 'POST',
          body: JSON.stringify({
            displayName: newStaffName.trim(),
            email: newStaffEmail.trim(),
            password: newStaffPassword,
            role: newStaffRole,
            dailyRechargeLimit: parsedLimit,
            confirmAdminGrant:
              newStaffRole === 'ADMINISTRADOR' ? confirmAdminGrant : undefined,
          }),
        },
      );
      toast.success(
        `Personal creado: ${res.staffMember.displayName} (${res.staffMember.role} · ${res.staffMember.publicId})`,
      );
      setNewStaffName('');
      setNewStaffEmail('');
      setNewStaffPassword('');
      setConfirmAdminGrant(false);
      setShowCreateStaffForm(false);
      await loadStaffMembers();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo crear la cuenta de personal.');
    } finally {
      setIsCreatingStaff(false);
    }
  };

  const handleSaveModeratorLimit = async (staffId: string) => {
    const rawVal = (editingLimitMap[staffId] || '0').trim();
    if (!/^\d+$/.test(rawVal)) {
      toast.error('El límite diario debe ser un número entero positivo o cero.');
      return;
    }
    try {
      await apiRequest(`/admin/staff/${staffId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          dailyRechargeLimit: Number(rawVal),
        }),
      });
      toast.success('Límite diario actualizado inmediatamente.');
      await loadStaffMembers();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo actualizar el límite diario.');
    }
  };

  const handleToggleStaffStatus = async (staff: StaffMemberItem) => {
    const nextStatus = staff.status === 'ACTIVO' ? 'BLOQUEADO' : 'ACTIVO';
    try {
      await apiRequest(`/admin/staff/${staff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      toast.success(
        `Estado de ${staff.displayName} cambiado a ${nextStatus}.`,
      );
      await loadStaffMembers();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo cambiar el estado del personal.');
    }
  };

  const handleLogout = async () => {
    await logout();
    toast.success('Sesión cerrada.');
    navigate('/', { replace: true });
  };

  if (accessDenied || user?.role === 'JUGADOR') {
    return (
      <div className="min-h-dvh text-slate-100 flex items-center justify-center px-4 py-8">
        <main className="w-full max-w-md rounded-2xl border border-rose-400/50 bg-[#0A162D]/95 p-6 text-center shadow-card space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-400/40 bg-rose-500/15 text-rose-400">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-extrabold text-petrol">
            Acceso denegado
          </h1>
          <p className="text-xs font-medium leading-relaxed text-petrol-muted">
            {globalError ||
              'Tu cuenta tiene rol de JUGADOR y no cuenta con permisos para consultar el panel administrativo ni operar la caja.'}
          </p>
          <div className="pt-1 flex flex-col gap-2.5">
            <Button asChild variant="default" size="full">
              <Link to="/panel">Volver a mi panel de jugador</Link>
            </Button>
            <Button asChild variant="secondary" size="full">
              <Link to="/">Ir a la página de inicio</Link>
            </Button>
          </div>
        </main>
      </div>
    );
  }

  const parsedPreviewAmount =
    amountInput.trim() && /^\d+$/.test(amountInput.trim())
      ? Number(amountInput.trim())
      : 0;

  const previousAvailable = cashierTarget?.player.balance ?? 0;
  const previousReserved = cashierTarget?.player.reservedBalance ?? 0;
  let resultingAvailable = previousAvailable;
  let resultingReserved = previousReserved;

  if (cashierTarget && parsedPreviewAmount > 0) {
    if (opMode === 'RECARGA') {
      resultingAvailable = previousAvailable + parsedPreviewAmount;
    } else if (opMode === 'RESERVAR_RETIRO') {
      resultingAvailable = Math.max(0, previousAvailable - parsedPreviewAmount);
      resultingReserved = previousReserved + parsedPreviewAmount;
    } else if (opMode === 'CORRECCION') {
      resultingAvailable =
        correctionDirection === 'AGREGAR'
          ? previousAvailable + parsedPreviewAmount
          : Math.max(0, previousAvailable - parsedPreviewAmount);
    }
  }

  // Texto exacto de la acción final en la hoja de confirmación
  const exactActionButtonText =
    opMode === 'RECARGA'
      ? `Acreditar ${parsedPreviewAmount} monedas`
      : opMode === 'RESERVAR_RETIRO'
        ? `Reservar ${parsedPreviewAmount} monedas`
        : correctionDirection === 'AGREGAR'
          ? `Agregar ${parsedPreviewAmount} monedas`
          : `Quitar ${parsedPreviewAmount} monedas`;

  const operationTypeLabel =
    opMode === 'RECARGA'
      ? 'Acreditación de recarga'
      : opMode === 'RESERVAR_RETIRO'
        ? 'Reserva de retiro'
        : correctionDirection === 'AGREGAR'
          ? 'Corrección de saldo (+)'
          : 'Corrección de saldo (-)';

  const isAdmin = user?.role === 'ADMINISTRADOR';

  const tabs: Array<{
    key: AdminTabKey;
    label: string;
    icon: React.FC<{ className?: string }>;
    adminOnly?: boolean;
  }> = [
    { key: 'CAJA', label: 'Caja', icon: Wallet },
    {
      key: 'CONCILIACION',
      label: 'Conciliación',
      icon: ShieldCheck,
      adminOnly: true,
    },
    { key: 'RONDA', label: 'Ronda', icon: CircleDot, adminOnly: true },
    { key: 'LIMITES', label: 'Límites', icon: Sliders, adminOnly: true },
    { key: 'RETIROS', label: 'Retiros', icon: Clock, adminOnly: true },
    { key: 'HISTORIAL', label: 'Historial', icon: History },
    { key: 'TRANSFERENCIAS', label: 'Transferencias', icon: Send },
    { key: 'DIRECTORIO', label: 'Jugadores', icon: Users, adminOnly: true },
    { key: 'PERSONAL', label: 'Personal', icon: Shield, adminOnly: true },
  ];

  const visibleTabs = tabs.filter((t) => !t.adminOnly || isAdmin);
  const currentTabMeta =
    visibleTabs.find((t) => t.key === activeTab) || visibleTabs[0];

  return (
    <div className="min-h-dvh lg:h-dvh text-slate-100 flex flex-col lg:overflow-hidden">
      {/* Encabezado móvil compacto: 1 sola fila limpia con símbolo "b", sección activa y botón de Menú */}
      <header className="shrink-0 sticky top-0 z-30 border-b border-ivory-border bg-[#050C1B]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo variant="symbol" size="md" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-extrabold text-petrol">
                  {currentTabMeta.label}
                </span>
                <span className="rounded-full border border-mint-border bg-mint px-2 py-0.5 text-[10px] font-extrabold text-forest">
                  {user?.role === 'ADMINISTRADOR' ? 'ADMIN' : 'MOD'}
                </span>
              </div>
              <span className="block truncate text-[11px] font-medium text-petrol-muted">
                {user?.displayName} ({user?.publicId})
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Acceso rápido a Caja si estamos en otra sección en móvil */}
            {activeTab !== 'CAJA' && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setActiveTab('CAJA')}
                className="lg:hidden"
              >
                <Wallet className="h-4 w-4 text-forest" />
                <span>Caja</span>
              </Button>
            )}

            {/* Botón de Menú compacto en móvil/tableta */}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú de secciones"
              data-testid="admin-mobile-menu-btn"
              className="lg:hidden"
            >
              <Menu className="h-4 w-4 text-petrol" />
              <span>Menú</span>
            </Button>

            {/* Acciones en escritorio */}
            <div className="hidden lg:flex items-center gap-2">
              <Button asChild variant="secondary" size="sm">
                <Link to="/panel">Vista jugador</Link>
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={handleLogout}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Salir</span>
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Menú móvil desplegable (Sheet) con las secciones del panel e información técnica del entorno */}
      <Dialog open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <DialogContent>
          <DialogTitle>Secciones del panel</DialogTitle>
          <DialogDescription>
            Operador activo: <strong>{user?.displayName}</strong> ({user?.role})
          </DialogDescription>

          <nav
            aria-label="Menú móvil de administración"
            className="grid grid-cols-1 gap-2 pt-1"
          >
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const isCurrent = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.key);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex min-h-[46px] items-center justify-between rounded-xl border px-4 py-2.5 text-sm font-extrabold transition-colors ${
                    isCurrent
                      ? 'border-forest bg-forest text-white'
                      : 'border-ivory-border bg-ivory text-petrol hover:bg-mint-soft'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                  </span>
                  {isCurrent && (
                    <span className="text-xs font-bold opacity-90">Activa</span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Información de entorno (día operativo, zona horaria y nombre técnico de la base) */}
          <div className="rounded-xl border border-ivory-border bg-ivory p-3 text-[11px] font-medium text-petrol-muted space-y-1">
            {staffInfo && (
              <p>
                Día operativo:{' '}
                <strong className="font-bold text-petrol">
                  {staffInfo.operationDay}
                </strong>{' '}
                ({staffInfo.timezone})
              </p>
            )}
            {envDatabaseName && (
              <p>
                Base conectada:{' '}
                <strong className="font-mono font-bold text-forest">
                  {envDatabaseName}
                </strong>
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button
              asChild
              variant="secondary"
              size="sm"
              onClick={() => setMobileMenuOpen(false)}
            >
              <Link to="/panel">Vista jugador</Link>
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={() => {
                setMobileMenuOpen(false);
                handleLogout();
              }}
            >
              <LogOut className="h-4 w-4" />
              <span>Cerrar sesión</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Contenedor principal con barra lateral y contenido de scroll independiente en escritorio */}
      <div className="mx-auto flex w-full max-w-7xl flex-1 gap-6 px-4 py-4 lg:py-5 lg:overflow-hidden">
        {/* Barra lateral para escritorio con su propio scroll independiente */}
        <aside
          aria-label="Navegación lateral del panel"
          className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:overflow-y-auto pr-1 pb-6 space-y-4"
        >
          <div className="space-y-4">
            <nav className="space-y-1.5 rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-3 shadow-card">
              {visibleTabs.map((tab) => {
                const Icon = tab.icon;
                const isCurrent = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3.5 py-2 text-sm font-extrabold transition-colors ${
                      isCurrent
                        ? 'bg-mint text-forest border border-mint-border'
                        : 'text-petrol-muted hover:bg-ivory hover:text-petrol'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-3.5 shadow-card text-xs text-petrol-muted space-y-1">
              <p className="font-extrabold text-petrol">Entorno del panel</p>
              {staffInfo && (
                <p>
                  Día: <strong>{staffInfo.operationDay}</strong> (
                  {staffInfo.timezone})
                </p>
              )}
              {envDatabaseName && (
                <p>
                  Base:{' '}
                  <strong className="font-mono text-forest">
                    {envDatabaseName}
                  </strong>
                </p>
              )}
            </div>
          </div>
        </aside>

        {/* Área de trabajo principal con su propio scroll independiente */}
        <main className="min-w-0 flex-1 space-y-4 lg:overflow-y-auto lg:pr-2 pb-10">
          {globalError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-400/50 bg-rose-500/15 p-3.5 text-xs font-semibold text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{globalError}</span>
            </div>
          )}

          {/* Tarjeta de cupo diario del MODERADOR: de un vistazo muestra cupo, utilizado y disponible */}
          {staffInfo?.role === 'MODERADOR' && staffInfo.quota && (
            <section
              aria-label="Tu cupo diario de recargas"
              className="rounded-2xl border border-mint-border bg-[#0A162D]/95 p-4 shadow-card space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-forest">
                  Cupo diario de moderador
                </span>
                <span className="text-[11px] font-bold text-petrol-muted tabular-nums">
                  {staffInfo.quota.operationDay} · {staffInfo.quota.timezone}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-ivory px-2.5 py-2">
                  <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                    Cupo diario
                  </span>
                  <span
                    data-testid="mod-daily-limit"
                    className="text-sm font-extrabold text-petrol tabular-nums"
                  >
                    {staffInfo.quota.dailyLimit}
                  </span>
                </div>
                <div className="rounded-xl bg-gold-light/60 px-2.5 py-2">
                  <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                    Utilizado
                  </span>
                  <span
                    data-testid="mod-consumed-today"
                    className="text-sm font-extrabold text-petrol tabular-nums"
                  >
                    {staffInfo.quota.consumedToday}
                  </span>
                </div>
                <div className="rounded-xl bg-mint px-2.5 py-2">
                  <span className="block text-[10px] font-extrabold uppercase text-forest">
                    Queda hoy
                  </span>
                  <span
                    data-testid="mod-remaining-today"
                    className="text-sm font-extrabold text-forest tabular-nums"
                  >
                    {staffInfo.quota.remainingToday}
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* ==================== SECCIÓN 1: CAJA ==================== */}
          {activeTab === 'CAJA' && (
            <div className="space-y-4">
              {/* Buscador compacto por ID público */}
              <section
                aria-label="Buscador de jugador en Caja"
                className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-4 shadow-card space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h1 className="text-base font-extrabold text-petrol">
                    Caja · Buscar jugador por ID
                  </h1>
                  <span className="text-[11px] font-bold text-petrol-soft">
                    Ej. BL-7K4M9Q
                  </span>
                </div>

                <form
                  onSubmit={(e) => handleLookupPlayer(e)}
                  className="flex gap-2"
                >
                  <div className="relative flex-1">
                    <label htmlFor="cashier-lookup-id" className="sr-only">
                      ID público del jugador
                    </label>
                    <Input
                      id="cashier-lookup-id"
                      type="text"
                      placeholder="ID del jugador (BL-...)"
                      value={lookupInput}
                      onChange={(e) =>
                        setLookupInput(e.target.value.toUpperCase())
                      }
                      className="uppercase font-extrabold tracking-wide pr-9"
                    />
                    {lookupInput && (
                      <button
                        type="button"
                        onClick={() => {
                          setLookupInput('');
                          resetOperationForm(false);
                        }}
                        aria-label="Limpiar ID"
                        className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-petrol-muted hover:bg-ivory-warm hover:text-petrol"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <Button
                    type="submit"
                    variant="default"
                    disabled={isLookingUp}
                    className="shrink-0 px-4"
                  >
                    {isLookingUp ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="h-4 w-4" />
                    )}
                    <span>Buscar</span>
                  </Button>
                </form>

                {lastCompletedSummary && (
                  <div
                    role="status"
                    data-testid="cashier-completed-banner"
                    className="rounded-xl border border-mint-border bg-mint-soft p-3 text-xs text-petrol space-y-0.5"
                  >
                    <div className="flex items-center gap-1.5 font-extrabold text-forest">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{lastCompletedSummary.title}</span>
                    </div>
                    <p className="font-medium text-petrol-muted tabular-nums">
                      Jugador:{' '}
                      <strong className="text-petrol">
                        {lastCompletedSummary.publicId}
                      </strong>{' '}
                      · Importe:{' '}
                      <strong className="text-petrol">
                        {lastCompletedSummary.amount}
                      </strong>{' '}
                      · Nuevo disp:{' '}
                      <strong className="text-forest">
                        {lastCompletedSummary.balanceAfter}
                      </strong>{' '}
                      (Res: {lastCompletedSummary.reservedAfter})
                    </p>
                  </div>
                )}

                {opFieldError && !cashierTarget && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-400/50 bg-rose-500/15 p-3 text-xs font-bold text-rose-200"
                  >
                    {opFieldError}
                  </div>
                )}
              </section>

              {/* Resumen compacto del jugador y formulario de operación */}
              {cashierTarget && (
                <section
                  aria-label="Operación sobre jugador seleccionado"
                  className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-4 shadow-card space-y-4"
                >
                  {/* Resumen compacto del jugador: Nombre, ID, Estado y Saldos en una sola franja clara */}
                  <div className="rounded-xl border border-mint-border bg-mint-soft p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        data-testid="cashier-player-id"
                        className="text-sm font-extrabold text-forest tabular-nums"
                      >
                        {cashierTarget.player.publicId}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                          cashierTarget.player.status === 'ACTIVO'
                            ? 'bg-mint text-forest border border-mint-border'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-400/50'
                        }`}
                      >
                        {cashierTarget.player.status}
                      </span>
                    </div>

                    <div className="flex items-end justify-between gap-2 border-t border-mint-border/70 pt-2">
                      <h2
                        data-testid="cashier-player-name"
                        className="text-base font-extrabold text-petrol leading-tight"
                      >
                        {cashierTarget.player.displayName}
                      </h2>

                      <div className="flex items-center gap-3 text-right shrink-0">
                        <div>
                          <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                            Disponible
                          </span>
                          <span
                            data-testid="cashier-player-available"
                            className="text-lg font-extrabold text-petrol tabular-nums"
                          >
                            {cashierTarget.player.balance}
                          </span>
                        </div>
                        <div className="border-l border-mint-border pl-3">
                          <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                            Reservado
                          </span>
                          <span
                            data-testid="cashier-player-reserved"
                            className="text-lg font-extrabold text-forest tabular-nums"
                          >
                            {cashierTarget.player.reservedBalance}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Selector compacto de operación */}
                  <div>
                    <span className="mb-1.5 block text-xs font-extrabold text-petrol-muted">
                      Tipo de operación
                    </span>
                    <div
                      className={`grid gap-2 ${
                        isAdmin ? 'grid-cols-3' : 'grid-cols-1'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setOpMode('RECARGA');
                          setShowConfirmStep(false);
                          setOpFieldError(null);
                        }}
                        className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-extrabold transition-colors ${
                          opMode === 'RECARGA'
                            ? 'border-forest bg-forest text-white shadow-sm'
                            : 'border-ivory-border bg-ivory text-petrol hover:bg-mint-soft'
                        }`}
                      >
                        <ArrowDownLeft className="h-4 w-4 shrink-0" />
                        <span>Recarga</span>
                      </button>

                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setOpMode('RESERVAR_RETIRO');
                              setShowConfirmStep(false);
                              setOpFieldError(null);
                            }}
                            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-extrabold transition-colors ${
                              opMode === 'RESERVAR_RETIRO'
                                ? 'border-forest bg-forest text-white shadow-sm'
                                : 'border-ivory-border bg-ivory text-petrol hover:bg-mint-soft'
                            }`}
                          >
                            <ArrowUpRight className="h-4 w-4 shrink-0" />
                            <span>Reservar retiro</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setOpMode('CORRECCION');
                              setShowConfirmStep(false);
                              setOpFieldError(null);
                            }}
                            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-extrabold transition-colors ${
                              opMode === 'CORRECCION'
                                ? 'border-forest bg-forest text-white shadow-sm'
                                : 'border-ivory-border bg-ivory text-petrol hover:bg-mint-soft'
                            }`}
                          >
                            <Sliders className="h-4 w-4 shrink-0" />
                            <span>Corrección</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {opFieldError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-400/50 bg-rose-500/15 p-3 text-xs text-rose-200 space-y-2"
                    >
                      <p className="font-bold">{opFieldError}</p>
                      {networkRecoveryKey && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={handleCheckRecoveryStatus}
                          disabled={isSubmittingOp}
                        >
                          <RefreshCw className="h-4 w-4" />
                          <span>
                            Consultar estado de la operación antes de reintentar
                          </span>
                        </Button>
                      )}
                    </div>
                  )}

                  {/* Formulario de captura en Caja */}
                  <form
                    onSubmit={handlePrepareConfirmation}
                    noValidate
                    className="space-y-3"
                  >
                    {opMode === 'CORRECCION' && (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setCorrectionDirection('AGREGAR')}
                          className={`min-h-[44px] rounded-xl border text-xs font-extrabold ${
                            correctionDirection === 'AGREGAR'
                              ? 'border-forest bg-mint text-forest'
                              : 'border-ivory-border bg-ivory text-petrol-muted'
                          }`}
                        >
                          + Agregar monedas
                        </button>
                        <button
                          type="button"
                          onClick={() => setCorrectionDirection('QUITAR')}
                          className={`min-h-[44px] rounded-xl border text-xs font-extrabold ${
                            correctionDirection === 'QUITAR'
                              ? 'border-rose-400 bg-rose-500/15 text-rose-200'
                              : 'border-ivory-border bg-ivory text-petrol-muted'
                          }`}
                        >
                          - Quitar monedas
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="cashier-amount"
                          className="mb-1 block text-xs font-extrabold text-petrol"
                        >
                          Cantidad de monedas
                        </label>
                        <Input
                          id="cashier-amount"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          placeholder="Ej: 500"
                          value={amountInput}
                          onChange={(e) => setAmountInput(e.target.value)}
                          className="tabular-nums font-extrabold"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="cashier-reference"
                          className="mb-1 block text-xs font-extrabold text-petrol"
                        >
                          {opMode === 'RECARGA'
                            ? 'Referencia / Comprobante (único)'
                            : 'Referencia (opcional)'}
                        </label>
                        <Input
                          id="cashier-reference"
                          type="text"
                          placeholder={
                            opMode === 'RECARGA'
                              ? 'Ej: ZELLE-984120'
                              : 'Ej: WhatsApp 21:30'
                          }
                          value={referenceInput}
                          onChange={(e) => setReferenceInput(e.target.value)}
                        />
                      </div>
                    </div>

                    {opMode === 'CORRECCION' && (
                      <div>
                        <label
                          htmlFor="cashier-reason"
                          className="mb-1 block text-xs font-extrabold text-petrol"
                        >
                          Motivo obligatorio de la corrección
                        </label>
                        <Input
                          id="cashier-reason"
                          type="text"
                          placeholder="Ej: Ajuste por diferencia verificada"
                          value={reasonInput}
                          onChange={(e) => setReasonInput(e.target.value)}
                        />
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="cashier-internal-note"
                        className="mb-1 block text-xs font-bold text-petrol-muted"
                      >
                        Nota interna (opcional · solo personal)
                      </label>
                      <Input
                        id="cashier-internal-note"
                        type="text"
                        placeholder="Observación de auditoría"
                        value={internalNoteInput}
                        onChange={(e) => setInternalNoteInput(e.target.value)}
                      />
                    </div>

                    <div className="pt-1">
                      <Button
                        type="submit"
                        variant="default"
                        size="full"
                        data-testid="btn-open-cashier-confirm"
                      >
                        <span>Revisar resumen antes de confirmar</span>
                      </Button>
                    </div>
                  </form>

                  {/* Hoja inferior de confirmación (Bottom Sheet):
                      Reúne jugador, tipo de operación, cantidad, saldo anterior, saldo resultante
                      y botón con la acción exacta ("Acreditar 500 monedas", "Reservar 200 monedas") */}
                  <Dialog
                    open={showConfirmStep}
                    onOpenChange={setShowConfirmStep}
                  >
                    <DialogContent data-testid="cashier-confirmation-box">
                      <DialogTitle>Confirmar operación de caja</DialogTitle>
                      <DialogDescription>
                        Verifica los datos antes de aplicar el movimiento.
                      </DialogDescription>

                      <dl className="divide-y divide-ivory-border rounded-2xl border border-ivory-border bg-ivory px-4 py-2 text-xs">
                        <div className="flex items-center justify-between py-2">
                          <dt className="font-bold text-petrol-muted">
                            Jugador
                          </dt>
                          <dd className="font-extrabold text-petrol tabular-nums">
                            {cashierTarget.player.displayName} (
                            <span className="text-forest">
                              {cashierTarget.player.publicId}
                            </span>
                            )
                          </dd>
                        </div>

                        <div className="flex items-center justify-between py-2">
                          <dt className="font-bold text-petrol-muted">
                            Operación
                          </dt>
                          <dd className="font-extrabold text-petrol">
                            {operationTypeLabel}
                          </dd>
                        </div>

                        <div className="flex items-center justify-between py-2">
                          <dt className="font-bold text-petrol-muted">
                            Cantidad
                          </dt>
                          <dd className="text-sm font-extrabold text-forest tabular-nums">
                            {parsedPreviewAmount} monedas
                          </dd>
                        </div>

                        <div className="flex items-center justify-between py-2">
                          <dt className="font-bold text-petrol-muted">
                            Saldo anterior
                          </dt>
                          <dd className="font-bold text-petrol-muted tabular-nums">
                            Disp: {previousAvailable} · Res: {previousReserved}
                          </dd>
                        </div>

                        <div className="flex items-center justify-between py-2">
                          <dt className="font-extrabold text-petrol">
                            Saldo resultante
                          </dt>
                          <dd
                            data-testid="confirm-sheet-resulting-balance"
                            className="text-sm font-extrabold text-forest tabular-nums"
                          >
                            Disponible: {resultingAvailable} · Reservado:{' '}
                            {resultingReserved}
                          </dd>
                        </div>

                        {referenceInput.trim() && (
                          <div className="flex items-center justify-between py-2">
                            <dt className="font-bold text-petrol-muted">
                              Referencia
                            </dt>
                            <dd className="font-bold text-petrol">
                              {referenceInput.trim()}
                            </dd>
                          </div>
                        )}
                      </dl>

                      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={isSubmittingOp}
                          onClick={() => setShowConfirmStep(false)}
                        >
                          Modificar
                        </Button>
                        <Button
                          type="button"
                          variant="default"
                          disabled={isSubmittingOp}
                          onClick={handleConfirmOperation}
                          data-testid="btn-confirm-final-operation"
                        >
                          {isSubmittingOp ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              <span>Procesando...</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-4 w-4" />
                              <span>{exactActionButtonText}</span>
                            </>
                          )}
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>

                  {/* Retiros reservados pendientes de este jugador */}
                  {isAdmin && cashierTarget.pendingWithdrawals.length > 0 && (
                    <div className="border-t border-ivory-border pt-3.5 space-y-2.5">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-petrol">
                        Retiros pendientes del jugador (
                        {cashierTarget.pendingWithdrawals.length})
                      </h3>
                      <div className="space-y-2">
                        {cashierTarget.pendingWithdrawals.map((w) => (
                          <div
                            key={w.id}
                            className="flex flex-col justify-between gap-2.5 rounded-xl border border-gold-edge/40 bg-gold-light/35 p-3 sm:flex-row sm:items-center"
                          >
                            <div>
                              <span className="text-sm font-extrabold text-petrol tabular-nums">
                                {w.amount} monedas en reserva
                              </span>
                              <p className="text-[11px] font-medium text-petrol-muted">
                                Ref: {w.requestReference || '—'} ·{' '}
                                {formatDateTime(w.createdAt)}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="default"
                                size="sm"
                                onClick={() => {
                                  setActiveTab('RETIROS');
                                  setResolvingWithdrawal({
                                    withdrawal: {
                                      ...w,
                                      player: cashierTarget.player,
                                    },
                                    action: 'PAGAR',
                                    referenceOrReason: '',
                                    internalNote: '',
                                    idempotencyKey:
                                      generateIdempotencyKey('pay-retiro'),
                                  });
                                }}
                              >
                                Confirmar pago
                              </Button>
                              <Button
                                type="button"
                                variant="danger"
                                size="sm"
                                onClick={() => {
                                  setActiveTab('RETIROS');
                                  setResolvingWithdrawal({
                                    withdrawal: {
                                      ...w,
                                      player: cashierTarget.player,
                                    },
                                    action: 'CANCELAR',
                                    referenceOrReason: '',
                                    internalNote: '',
                                    idempotencyKey:
                                      generateIdempotencyKey('cancel-retiro'),
                                  });
                                }}
                              >
                                Cancelar retiro
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Control de bloqueo de cuenta para el ADMINISTRADOR */}
                  {isAdmin && (
                    <div className="flex items-center justify-between gap-3 border-t border-ivory-border pt-3">
                      <span className="text-xs font-medium text-petrol-muted">
                        Acceso de la cuenta (conserva saldos e historial)
                      </span>
                      <Button
                        type="button"
                        variant={
                          cashierTarget.player.status === 'ACTIVO'
                            ? 'danger'
                            : 'secondary'
                        }
                        size="sm"
                        onClick={() =>
                          handleTogglePlayerStatus(
                            cashierTarget.player.publicId,
                            cashierTarget.player.status,
                          )
                        }
                      >
                        {cashierTarget.player.status === 'ACTIVO' ? (
                          <>
                            <Ban className="h-4 w-4" />
                            <span>Bloquear jugador</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-4 w-4 text-forest" />
                            <span>Desbloquear</span>
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* ==================== SECCIÓN OPERACIÓN Y CONCILIACIÓN PARA EDY (FASE 5 · EXCLUSIVO ADMINISTRADOR) ==================== */}
          {activeTab === 'CONCILIACION' && isAdmin && (
            <section
              aria-label="Panel de operación y conciliación de la mesa y la caja"
              data-testid="admin-operations-reconciliation-panel"
              className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-4 sm:p-5 shadow-card space-y-4"
            >
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="inline-block rounded-full border border-mint-border bg-mint px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-forest">
                    Operación y Conciliación · Fase 5
                  </span>
                  <h1 className="mt-1 text-base font-extrabold text-petrol">
                    Control Operativo y Conciliación por Ronda y Fecha
                  </h1>
                  <p className="text-xs font-medium text-petrol-muted">
                    Audita el cierre automático, el resultado neto del juego
                    (apuestas menos premios), los movimientos de caja en
                    custodia y la conciliación ticket por ticket.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filtrar conciliación por fecha operativa"
                    data-testid="ops-date-filter-select"
                    value={opsDateFilter}
                    onChange={(e) => {
                      setOpsDateFilter(e.target.value);
                      setOpsRoundsPage(1);
                    }}
                    className="min-h-[42px] rounded-xl border border-ivory-border bg-ivory px-3 py-1.5 text-xs font-extrabold text-petrol"
                  >
                    <option value="ALL">Todas las fechas</option>
                    {(opsSummary?.availableDates ?? []).map((dt) => (
                      <option key={dt} value={dt}>
                        Fecha {dt}
                      </option>
                    ))}
                  </select>

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => loadOperationsSummary(opsDateFilter)}
                    disabled={isLoadingOpsSummary}
                    data-testid="btn-refresh-ops-summary"
                  >
                    <RefreshCw
                      className={`h-4 w-4 text-forest ${
                        isLoadingOpsSummary ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Actualizar</span>
                  </Button>
                </div>
              </div>

              {isLoadingOpsSummary && !opsSummary ? (
                <div className="py-8 text-center text-xs font-bold text-petrol-muted">
                  Cargando métricas operativas y conciliación...
                </div>
              ) : !opsSummary ? (
                <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-6 text-center text-xs font-bold text-petrol-muted">
                  No se pudieron cargar los datos de conciliación.
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Control Explícito de Operaciones Reales en Producción (Killswitch · Fase 6) */}
                  <div
                    data-testid="admin-real-operations-card"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/50 bg-amber-400/15 p-3.5 text-amber-200"
                  >
                    <div className="space-y-0.5 min-w-[240px] flex-1">
                      <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                        Control de Operación Real (Producción)
                      </span>
                      <h3 className="text-xs font-extrabold text-petrol">
                        Estado:{' '}
                        {roundSummary?.realOperations?.realOperationsEnabled
                          ? 'ACTIVADA (Apuestas y recargas en curso)'
                          : 'DESACTIVADA · Modo Seguro para Revisión de Edy'}
                      </h3>
                      <p className="text-[11px] font-medium text-amber-300/85">
                        {roundSummary?.realOperations?.realOperationsEnabled
                          ? 'Las apuestas y recargas reales están habilitadas para los jugadores.'
                          : 'La operación real permanece en pausa hasta que Edy confirme mercado autorizado, canal de transferencias y fondo de premios.'}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant={
                        roundSummary?.realOperations?.realOperationsEnabled
                          ? 'danger'
                          : 'default'
                      }
                      size="sm"
                      disabled={isUpdatingOpsToggle}
                      onClick={() =>
                        handleToggleRealOperations(
                          !roundSummary?.realOperations?.realOperationsEnabled,
                        )
                      }
                    >
                      {isUpdatingOpsToggle
                        ? 'Actualizando...'
                        : roundSummary?.realOperations?.realOperationsEnabled
                        ? 'Pausar Operación Real'
                        : 'Habilitar Operación Real'}
                    </Button>
                  </div>

                  {/* 1. MONITOR DE CIERRE AUTOMÁTICO, RONDAS VENCIDAS PENDIENTES E INCIDENCIAS */}
                  <div
                    data-testid="ops-autoclose-monitor"
                    className="rounded-2xl border border-ivory-border bg-ivory p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-petrol">
                        Estado del Cierre Automático
                      </span>
                      <span
                        data-testid="ops-last-autoclose-source"
                        className="rounded-full border border-mint-border bg-mint px-2.5 py-0.5 text-[10px] font-extrabold text-forest"
                      >
                        Última ronda liquidada:{' '}
                        {opsSummary.autoCloseMonitor.lastSettledRoundCode ||
                          '—'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div className="rounded-xl border border-ivory-border bg-[#0A162D]/95 p-3">
                        <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                          Último cierre automático correcto
                        </span>
                        <span
                          data-testid="ops-last-autoclose-time"
                          className="mt-0.5 block text-xs font-extrabold text-petrol tabular-nums"
                        >
                          {opsSummary.autoCloseMonitor
                            .lastSuccessfulAutoCloseAt
                            ? formatDateTime(
                                opsSummary.autoCloseMonitor
                                  .lastSuccessfulAutoCloseAt,
                              )
                            : 'Sin cierres registrados aún'}
                        </span>
                      </div>

                      <div
                        className={`rounded-xl border p-3 ${
                          opsSummary.autoCloseMonitor.overduePendingCount > 0
                            ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
                            : 'border-mint-border bg-[#0A162D]/95 text-petrol'
                        }`}
                      >
                        <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                          Rondas vencidas aún pendientes
                        </span>
                        <span
                          data-testid="ops-overdue-pending-count"
                          className="mt-0.5 block text-sm font-extrabold tabular-nums"
                        >
                          {opsSummary.autoCloseMonitor.overduePendingCount}{' '}
                          rondas
                        </span>
                      </div>

                      <div
                        className={`rounded-xl border p-3 ${
                          opsSummary.autoCloseMonitor.incidentCount > 0
                            ? 'border-rose-400/50 bg-rose-500/15 text-rose-200'
                            : 'border-mint-border bg-[#0A162D]/95 text-petrol'
                        }`}
                      >
                        <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                          Rondas en incidencia
                        </span>
                        <span
                          data-testid="ops-incident-rounds-count"
                          className="mt-0.5 block text-sm font-extrabold tabular-nums"
                        >
                          {opsSummary.autoCloseMonitor.incidentCount} rondas
                        </span>
                      </div>
                    </div>

                    {/* Listado rápido si hay rondas vencidas pendientes o en incidencia */}
                    {(opsSummary.autoCloseMonitor.overduePendingRounds.length >
                      0 ||
                      opsSummary.autoCloseMonitor.incidentRounds.length >
                        0) && (
                      <div className="space-y-1.5 pt-1">
                        {opsSummary.autoCloseMonitor.overduePendingRounds.map(
                          (r) => (
                            <div
                              key={`overdue-${r.publicCode}`}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/50 bg-amber-400/15 px-3 py-2 text-xs text-amber-200"
                            >
                              <div>
                                <strong className="tabular-nums">
                                  {r.publicCode}
                                </strong>{' '}
                                · Vencida ({r.pendingTicketsCount} tickets
                                pendientes · Diferencia: {r.discrepancyAmount}{' '}
                                monedas)
                              </div>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  handleOpenRoundReconciliationDetail(
                                    r.publicCode,
                                    true,
                                  )
                                }
                              >
                                Ver tickets pendientes
                              </Button>
                            </div>
                          ),
                        )}

                        {opsSummary.autoCloseMonitor.incidentRounds.map((r) => (
                          <div
                            key={`inc-${r.publicCode}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-400/50 bg-rose-500/15 px-3 py-2 text-xs text-rose-200"
                          >
                            <div>
                              <strong className="tabular-nums">
                                {r.publicCode}
                              </strong>{' '}
                              · EN INCIDENCIA:{' '}
                              {r.incidentReason ||
                                'Fallo de verificación SHA-256'}
                            </div>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                handleOpenRoundReconciliationDetail(
                                  r.publicCode,
                                  true,
                                )
                              }
                            >
                              Inspeccionar ronda
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 2. SEPARACIÓN ESTRICTA: RESULTADO DEL JUEGO VS. MOVIMIENTOS DE CAJA */}
                  <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                    {/* Bloque A: Resultado del Juego (Apuestas menos Premios) */}
                    <div
                      data-testid="ops-game-result-card"
                      className="rounded-2xl border-2 border-mint-border bg-mint-soft/50 p-4 space-y-3"
                    >
                      <div>
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest">
                          1. Resultado del Juego (Mesa)
                        </span>
                        <h2 className="text-sm font-extrabold text-petrol">
                          Apuestas menos Premios
                        </h2>
                        <p className="text-[11px] font-medium text-petrol-muted">
                          Excluye recargas y retiros de caja. Mide únicamente la
                          actividad de las rondas.
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                        <div className="rounded-xl border border-ivory-border bg-[#0A162D]/95 p-2.5">
                          <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                            Importe apostado
                          </span>
                          <strong
                            data-testid="ops-game-total-wagered"
                            className="text-sm font-extrabold text-petrol"
                          >
                            {opsSummary.gameResult.totalWagered} monedas
                          </strong>
                          <span className="block text-[10px] font-bold text-petrol-muted">
                            {opsSummary.gameResult.totalTickets} tickets en{' '}
                            {opsSummary.gameResult.roundsCount} rondas
                          </span>
                        </div>

                        <div className="rounded-xl border border-ivory-border bg-[#0A162D]/95 p-2.5">
                          <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                            Premios acreditados
                          </span>
                          <strong
                            data-testid="ops-game-total-credited"
                            className="text-sm font-extrabold text-forest"
                          >
                            {opsSummary.gameResult.totalCreditedPrizes} monedas
                          </strong>
                          <span className="block text-[10px] font-bold text-petrol-muted">
                            Esperados:{' '}
                            {opsSummary.gameResult.totalExpectedPrizes}
                          </span>
                        </div>

                        <div className="rounded-xl border border-ivory-border bg-[#0A162D]/95 p-2.5">
                          <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                            Premios pendientes
                          </span>
                          <strong
                            data-testid="ops-game-total-pending"
                            className="text-sm font-extrabold text-petrol"
                          >
                            {opsSummary.gameResult.totalPendingPrizes} monedas
                          </strong>
                        </div>

                        <div className="rounded-xl border border-ivory-border bg-[#0A162D]/95 p-2.5">
                          <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                            Diferencia contable
                          </span>
                          <strong
                            data-testid="ops-game-total-discrepancy"
                            className={`text-sm font-extrabold ${
                              opsSummary.gameResult.totalDiscrepancy === 0
                                ? 'text-forest'
                                : 'text-rose-400'
                            }`}
                          >
                            {opsSummary.gameResult.totalDiscrepancy} monedas
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center justify-between rounded-xl border border-forest/30 bg-[#0A162D]/95 px-3.5 py-2.5 text-xs tabular-nums">
                        <span className="font-extrabold text-petrol">
                          Resultado del juego antes de gastos (Apuestas − Premios):
                        </span>
                        <strong
                          data-testid="ops-game-net-result"
                          className={`text-sm font-black ${
                            opsSummary.gameResult.netGameResult >= 0
                              ? 'text-forest'
                              : 'text-amber-300'
                          }`}
                        >
                          {opsSummary.gameResult.netGameResult >= 0 ? '+' : ''}
                          {opsSummary.gameResult.netGameResult} monedas
                        </strong>
                      </div>
                    </div>

                    {/* Bloque B: Movimientos de Caja (Custodia de Jugadores) */}
                    <div
                      data-testid="ops-cashier-summary-card"
                      className="rounded-2xl border border-ivory-border bg-ivory p-4 space-y-3"
                    >
                      <div>
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-petrol-muted">
                          2. Movimientos de Caja (Custodia)
                        </span>
                        <h2 className="text-sm font-extrabold text-petrol">
                          Recargas, Retiros y Correcciones
                        </h2>
                        <p
                          data-testid="ops-cashier-custody-note"
                          className="text-[11px] font-bold text-forest"
                        >
                          {opsSummary.cashierSummary.note}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                        <div className="rounded-xl border border-ivory-border bg-[#0A162D]/95 p-2.5">
                          <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                            Recargas acreditadas
                          </span>
                          <strong
                            data-testid="ops-cashier-recharges"
                            className="text-sm font-extrabold text-forest"
                          >
                            +{opsSummary.cashierSummary.recharges.totalAmount}{' '}
                            monedas
                          </strong>
                          <span className="block text-[10px] font-bold text-petrol-muted">
                            {opsSummary.cashierSummary.recharges.count}{' '}
                            operaciones
                          </span>
                        </div>

                        <div className="rounded-xl border border-ivory-border bg-[#0A162D]/95 p-2.5">
                          <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                            Retiros pendientes de pago
                          </span>
                          <strong
                            data-testid="ops-cashier-withdrawals-pending"
                            className="text-sm font-extrabold text-amber-300"
                          >
                            {
                              opsSummary.cashierSummary
                                .withdrawalsCurrentlyPending.totalAmount
                            }{' '}
                            monedas
                          </strong>
                          <span className="block text-[10px] font-bold text-petrol-muted">
                            {
                              opsSummary.cashierSummary
                                .withdrawalsCurrentlyPending.count
                            }{' '}
                            pendientes de pago
                          </span>
                        </div>

                        <div className="rounded-xl border border-ivory-border bg-[#0A162D]/95 p-2.5">
                          <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                            Retiros pagados / cancelados
                          </span>
                          <strong className="text-xs font-extrabold text-petrol">
                            Pagados:{' '}
                            {
                              opsSummary.cashierSummary.withdrawalsPaid
                                .totalAmount
                            }
                          </strong>
                          <span className="block text-[10px] font-bold text-petrol-muted">
                            Cancelados:{' '}
                            {
                              opsSummary.cashierSummary.withdrawalsCancelled
                                .totalAmount
                            }
                          </span>
                        </div>

                        <div className="rounded-xl border border-ivory-border bg-[#0A162D]/95 p-2.5">
                          <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                            Correcciones (+ / −)
                          </span>
                          <strong className="text-xs font-extrabold text-forest">
                            +
                            {
                              opsSummary.cashierSummary.correctionsAdd
                                .totalAmount
                            }{' '}
                            /{' '}
                            <span className="text-rose-400">
                              −
                              {
                                opsSummary.cashierSummary.correctionsSubtract
                                  .totalAmount
                              }
                            </span>
                          </strong>
                          <span className="block text-[10px] font-bold text-petrol-muted">
                            Ajustes auditables
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ivory-border bg-[#0A162D]/95 px-3.5 py-2 text-[11px] font-bold text-petrol tabular-nums">
                        <span>
                          Saldos actuales de jugadores (
                          {
                            opsSummary.cashierSummary.playerCustodyTotals
                              .playersCount
                          }
                          ):
                        </span>
                        <span>
                          Disp:{' '}
                          <strong className="text-forest">
                            {
                              opsSummary.cashierSummary.playerCustodyTotals
                                .totalAvailableBalance
                            }
                          </strong>{' '}
                          · Res:{' '}
                          <strong>
                            {
                              opsSummary.cashierSummary.playerCustodyTotals
                                .totalReservedBalance
                            }
                          </strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 3. RESUMEN POR RONDA CON APERTURA DE DETALLE DE CONCILIACIÓN */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-extrabold text-petrol">
                        Resumen por Ronda ({opsSummary.rounds.length})
                      </h2>
                      <span className="text-[11px] font-bold text-petrol-muted">
                        Toca una ronda para auditar sus tickets
                      </span>
                    </div>

                    {opsSummary.rounds.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-6 text-center text-xs font-bold text-petrol-muted">
                        No hay rondas registradas para la fecha seleccionada.
                      </div>
                    ) : (
                      <>
                        <div
                          data-testid="ops-rounds-list"
                          className="space-y-2.5"
                        >
                        {paginatedOpsRounds.map((r) => (
                          <article
                            key={r.publicCode}
                            data-testid={`ops-round-card-${r.publicCode}`}
                            className={`rounded-2xl border p-3.5 space-y-2.5 ${
                              r.hasDiscrepancy
                                ? 'border-amber-400/60 bg-amber-400/10'
                                : 'border-ivory-border bg-ivory'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="rounded-xl border border-petrol bg-gold px-2.5 py-1 text-xs font-black text-petrol-deep tabular-nums">
                                  {r.revealedWinningNumber !== null
                                    ? `#${r.revealedWinningNumber}`
                                    : 'En curso'}
                                </span>
                                <div>
                                  <span className="block text-sm font-extrabold text-petrol tabular-nums">
                                    Ronda {r.publicCode}
                                  </span>
                                  <span className="block text-[11px] font-bold text-petrol-muted tabular-nums">
                                    Fecha {r.operationDay} · Cierre:{' '}
                                    {formatDateTime(r.closesAt)}
                                  </span>
                                </div>
                              </div>

                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${
                                  r.status === 'LIQUIDADA' && !r.hasDiscrepancy
                                    ? 'border-mint-border bg-mint text-forest'
                                    : r.status === 'INCIDENCIA'
                                      ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                                      : 'border-gold-edge/40 bg-gold-light text-petrol'
                                }`}
                              >
                                {r.statusLabel}
                              </span>
                            </div>

                            {/* 6 métricas clave de conciliación por ronda (cómodas a 360 px) */}
                            <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#0A162D]/95 p-2.5 text-xs tabular-nums sm:grid-cols-3">
                              <div>
                                <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                                  Apostado / Tickets
                                </span>
                                <strong className="font-extrabold text-petrol">
                                  {r.totalWagered} mon. ({r.totalTickets} tk)
                                </strong>
                              </div>

                              <div>
                                <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                                  Premios esperados
                                </span>
                                <strong className="font-extrabold text-petrol">
                                  {r.expectedTotalPayout} monedas
                                </strong>
                              </div>

                              <div>
                                <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                                  Premios acreditados
                                </span>
                                <strong className="font-extrabold text-forest">
                                  {r.creditedTotalPayout} monedas
                                </strong>
                              </div>

                              <div>
                                <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                                  Pendientes
                                </span>
                                <strong className="font-extrabold text-petrol">
                                  {r.pendingTicketsCount} tk (
                                  {r.pendingPayoutAmount} mon.)
                                </strong>
                              </div>

                              <div>
                                <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                                  Diferencia contable
                                </span>
                                <strong
                                  data-testid={`ops-round-diff-${r.publicCode}`}
                                  className={`font-extrabold ${
                                    r.discrepancyAmount === 0 &&
                                    !r.hasDiscrepancy
                                      ? 'text-forest'
                                      : 'text-rose-400'
                                  }`}
                                >
                                  {r.discrepancyAmount} monedas
                                </strong>
                              </div>

                              <div>
                                <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                                  Resultado del juego antes de gastos
                                </span>
                                <strong className="font-extrabold text-petrol">
                                  {r.netRoundGameResult >= 0 ? '+' : ''}
                                  {r.netRoundGameResult} monedas
                                </strong>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                              <span className="text-[11px] font-bold text-petrol-muted">
                                {r.discrepantTicketsCount > 0 ? (
                                  <span className="text-rose-400 font-extrabold">
                                    {r.discrepantTicketsCount} ticket(s)
                                    explican diferencias o están pendientes
                                  </span>
                                ) : (
                                  <span className="text-forest">
                                    0 diferencias · Débitos y premios
                                    conciliados
                                  </span>
                                )}
                              </span>

                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  handleOpenRoundReconciliationDetail(
                                    r.publicCode,
                                    r.discrepantTicketsCount > 0,
                                  )
                                }
                                data-testid={`btn-open-reconcile-${r.publicCode}`}
                              >
                                <Search className="h-3.5 w-3.5 text-forest" />
                                <span>Detalle y tickets</span>
                              </Button>
                            </div>
                          </article>
                        ))}
                      </div>

                      <Pagination
                        currentPage={opsRoundsPage}
                        totalItems={opsSummary.rounds.length}
                        pageSize={OPS_ROUNDS_PAGE_SIZE}
                        onPageChange={setOpsRoundsPage}
                        itemName="rondas"
                        className="mt-2"
                      />
                    </>
                  )}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Hoja inferior / Modal de Detalle de Conciliación de una Ronda */}
          <Dialog
            open={reconciliationDialogOpen}
            onOpenChange={setReconciliationDialogOpen}
          >
            <DialogContent data-testid="round-reconciliation-dialog">
              <DialogTitle>
                {reconciliationDetail?.round
                  ? `Conciliación de Ronda ${reconciliationDetail.round.publicCode}`
                  : 'Conciliación de Ronda'}
              </DialogTitle>
              <DialogDescription>
                Revisión ticket por ticket de débitos de apuesta, premios
                esperados y premios acreditados.
              </DialogDescription>

              {isLoadingReconciliationDetail || !reconciliationDetail ? (
                <div className="py-6 text-center text-xs font-bold text-petrol-muted">
                  Analizando tickets y movimientos de la ronda...
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2 rounded-2xl border border-ivory-border bg-ivory p-3 tabular-nums">
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                        Apostado / Débitos
                      </span>
                      <strong className="font-extrabold text-petrol">
                        {reconciliationDetail.round.totalWagered} /{' '}
                        {reconciliationDetail.round.betMovementsAmount} mon.
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                        Ganador oficial
                      </span>
                      <strong className="font-extrabold text-petrol">
                        {reconciliationDetail.round.revealedWinningNumber !==
                        null
                          ? `#${reconciliationDetail.round.revealedWinningNumber}`
                          : 'Sin revelar'}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                        Esperado vs Acreditado
                      </span>
                      <strong className="font-extrabold text-forest">
                        {reconciliationDetail.round.expectedTotalPayout} vs{' '}
                        {reconciliationDetail.round.creditedTotalPayout} mon.
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                        Diferencia contable
                      </span>
                      <strong
                        data-testid="reconcile-modal-discrepancy-amount"
                        className={`font-extrabold ${
                          reconciliationDetail.round.discrepancyAmount === 0
                            ? 'text-forest'
                            : 'text-rose-400'
                        }`}
                      >
                        {reconciliationDetail.round.discrepancyAmount} mon. (
                        {reconciliationDetail.round.pendingTicketsCount} pend.)
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                        Resultado del juego antes de gastos
                      </span>
                      <strong className="font-extrabold text-petrol">
                        {reconciliationDetail.round.netRoundGameResult >= 0
                          ? '+'
                          : ''}
                        {reconciliationDetail.round.netRoundGameResult} mon.
                      </strong>
                    </div>
                  </div>

                  {/* Filtro para ver solo los tickets que explican la diferencia o todos */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      data-testid="reconcile-modal-discrepant-count"
                      className="font-extrabold text-petrol"
                    >
                      Tickets que explican diferencia:{' '}
                      {reconciliationDetail.discrepancyTicketsCount}
                    </span>
                    {reconciliationDetail.discrepancyTicketsCount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setShowOnlyDiscrepantTicketsInModal((prev) => !prev)
                        }
                        className="rounded-lg border border-ivory-border bg-ivory px-2.5 py-1 text-[11px] font-extrabold text-forest"
                      >
                        {showOnlyDiscrepantTicketsInModal
                          ? `Ver todos (${reconciliationDetail.tickets.length})`
                          : `Ver solo con diferencia (${reconciliationDetail.discrepancyTicketsCount})`}
                      </button>
                    )}
                  </div>

                  <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                    {(showOnlyDiscrepantTicketsInModal
                      ? reconciliationDetail.discrepancyTickets
                      : reconciliationDetail.tickets
                    ).map((tk) => (
                      <div
                        key={tk.id}
                        data-testid={`reconcile-ticket-${tk.ticketCode}`}
                        className={`rounded-xl border p-2.5 space-y-1 tabular-nums ${
                          tk.explainsDifference
                            ? 'border-rose-400/50 bg-rose-500/15 text-rose-200'
                            : tk.isWinningNumber
                              ? 'border-mint-border bg-mint-soft text-petrol'
                              : 'border-ivory-border bg-[#0A162D]/95 text-petrol'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-extrabold">
                            {tk.ticketCode} · #{tk.chosenNumber} ·{' '}
                            <span className="text-forest">
                              {tk.playerPublicId}
                            </span>
                          </span>
                          <span className="rounded-full border border-current/20 px-2 py-0.5 text-[10px] font-extrabold">
                            {tk.statusLabel}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span>
                            Apuesta: <strong>{tk.amount}</strong> (Débito:{' '}
                            <strong>{tk.betMovementAmount}</strong>)
                          </span>
                          <span>
                            Premio esp: <strong>{tk.expectedPayout}</strong> ·
                            Acred: <strong>{tk.prizeMovementAmount}</strong>
                          </span>
                        </div>
                        {tk.explainsDifference && tk.differenceReason && (
                          <p
                            data-testid={`reconcile-ticket-reason-${tk.ticketCode}`}
                            className="rounded-lg bg-[#0A162D]/80 px-2 py-1 text-[11px] font-extrabold text-rose-300"
                          >
                            Motivo: {tk.differenceReason}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="flex justify-end pt-1">
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={() => setReconciliationDialogOpen(false)}
                    >
                      Cerrar
                    </Button>
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>

          {/* ==================== SECCIÓN RONDA / EXPOSICIÓN (SOLO LECTURA PARA ADMINISTRADOR) ==================== */}
          {activeTab === 'RONDA' && isAdmin && (
            <section
              aria-label="Exposición de la ronda en curso (solo lectura)"
              className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-4 sm:p-5 shadow-card space-y-4"
            >
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="inline-block rounded-full border border-mint-border bg-mint px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-forest">
                    Vista de solo lectura · Ganador secreto protegido
                  </span>
                  <h1 className="mt-1 text-base font-extrabold text-petrol">
                    Exposición de la Mesa por Número (1 al 100)
                  </h1>
                  <p className="text-xs font-medium text-petrol-muted">
                    Consulta la ronda, el total de tickets, el importe apostado y
                    el premio total que correspondería a cada número si saliera
                    ganador.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {roundSummary && roundSummary.recentRounds.length > 1 && (
                    <select
                      aria-label="Seleccionar ronda a consultar"
                      value={
                        selectedRoundCodeFilter ||
                        roundSummary.round?.publicCode ||
                        ''
                      }
                      onChange={(e) =>
                        setSelectedRoundCodeFilter(e.target.value)
                      }
                      className="min-h-[44px] rounded-xl border border-ivory-border bg-ivory px-3 py-1.5 text-xs font-extrabold text-petrol"
                    >
                      {roundSummary.recentRounds.map((r) => (
                        <option key={r.id} value={r.publicCode}>
                          {r.publicCode} ({r.status})
                        </option>
                      ))}
                    </select>
                  )}

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => loadRoundSummary(selectedRoundCodeFilter)}
                    disabled={isLoadingRoundSummary}
                  >
                    <RefreshCw
                      className={`h-4 w-4 text-forest ${
                        isLoadingRoundSummary ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Actualizar</span>
                  </Button>
                </div>
              </div>

              {isLoadingRoundSummary ? (
                <div className="py-8 text-center text-xs font-bold text-petrol-muted">
                  Cargando resumen de la ronda...
                </div>
              ) : !roundSummary?.round ? (
                <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-6 text-center text-xs font-bold text-petrol-muted">
                  Aún no hay rondas registradas.
                </div>
              ) : (
                <>
                  {/* Tarjetas de métricas reales de la ronda */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-mint-border bg-mint-soft p-3.5">
                      <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                        Ronda consultada
                      </span>
                      <span
                        data-testid="admin-round-code"
                        className="mt-0.5 block text-lg font-extrabold text-forest tabular-nums"
                      >
                        {roundSummary.round.publicCode}
                      </span>
                      <span className="text-[11px] font-bold text-petrol-muted">
                        {roundSummary.round.statusLabel}
                      </span>
                    </div>

                    <div className="rounded-xl border border-ivory-border bg-ivory p-3.5">
                      <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                        Tickets emitidos
                      </span>
                      <span
                        data-testid="admin-round-total-tickets"
                        className="mt-0.5 block text-lg font-extrabold text-petrol tabular-nums"
                      >
                        {roundSummary.totalTickets} tickets
                      </span>
                      <span className="text-[11px] font-bold text-petrol-muted tabular-nums">
                        Multiplicador: {roundSummary.round.payoutMultiplier}x1
                      </span>
                    </div>

                    <div className="rounded-xl border border-ivory-border bg-ivory p-3.5">
                      <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                        Total apostado en la ronda
                      </span>
                      <span
                        data-testid="admin-round-total-wagered"
                        className="mt-0.5 block text-lg font-extrabold text-petrol tabular-nums"
                      >
                        {roundSummary.totalWagered} monedas
                      </span>
                      <span className="text-[11px] font-bold text-forest tabular-nums">
                        Máx. premio en un número:{' '}
                        {roundSummary.maxPossibleLiability}
                      </span>
                    </div>
                  </div>

                  {/* Tarjeta de configuración de límite de exposición por número (Edy · Fase 6) */}
                  <div
                    data-testid="admin-exposure-limit-card"
                    className="rounded-xl border border-gold/40 bg-gold/10 p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest">
                          Control de Riesgo de Edy
                        </span>
                        <h3 className="text-xs font-extrabold text-petrol">
                          Límite de Exposición de Premio por Número
                        </h3>
                      </div>
                      <span
                        data-testid="admin-current-exposure-limit-badge"
                        className="rounded-full border border-forest/30 bg-[#0A162D]/95 px-2.5 py-0.5 text-xs font-extrabold text-forest tabular-nums"
                      >
                        Límite actual:{' '}
                        {roundSummary.maxExposurePerNumber &&
                        roundSummary.maxExposurePerNumber > 0
                          ? `${roundSummary.maxExposurePerNumber} monedas`
                          : 'Sin límite (ilimitado)'}
                      </span>
                    </div>
                    <p className="text-[11px] text-petrol-muted">
                      Define cuánto premio total máximo acepta comprometer la mesa
                      en un mismo número. Las apuestas que superen este acumulado
                      son rechazadas atómicamente conservando el saldo del jugador.
                    </p>
                    <form
                      onSubmit={handleUpdateExposureLimit}
                      className="flex flex-wrap items-center gap-2 pt-1"
                    >
                      <input
                        type="number"
                        min="0"
                        step="100"
                        placeholder="Ej: 50000 (0 para ilimitado)"
                        value={exposureLimitInput}
                        onChange={(e) => setExposureLimitInput(e.target.value)}
                        className="h-8 flex-1 min-w-[180px] rounded-lg border border-ivory-border bg-[#0A162D]/95 px-2.5 text-xs font-bold text-petrol focus:border-forest focus:outline-none"
                      />
                      <Button
                        type="submit"
                        size="sm"
                        disabled={
                          isUpdatingExposureLimit || !exposureLimitInput.trim()
                        }
                      >
                        {isUpdatingExposureLimit
                          ? 'Guardando...'
                          : 'Actualizar límite'}
                      </Button>
                    </form>
                  </div>

                  {/* Huella SHA-256 pública de la ronda */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ivory-border bg-ivory px-3.5 py-2 text-[11px] text-petrol-muted">
                    <div className="min-w-0 flex-1">
                      <span className="font-extrabold text-petrol">
                        Huella SHA-256 ({roundSummary.round.formatVersion}):
                      </span>{' '}
                      <span className="break-all font-mono">
                        {roundSummary.round.commitmentHash}
                      </span>
                    </div>
                    {roundSummary.round.revealedWinningNumber !== null &&
                      roundSummary.round.revealedSecretHex !== null && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setAdminVerifierTarget({
                              roundCode: roundSummary.round!.publicCode,
                              formatVersion: roundSummary.round!.formatVersion,
                              commitmentHash:
                                roundSummary.round!.commitmentHash,
                              winningNumber:
                                roundSummary.round!.revealedWinningNumber!,
                              secretHex:
                                roundSummary.round!.revealedSecretHex!,
                              revealedAt: roundSummary.round!.revealedAt,
                            });
                            setAdminVerifierOpen(true);
                          }}
                          data-testid="btn-admin-verify-round"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 text-forest" />
                          <span>Verificar ronda</span>
                        </Button>
                      )}
                  </div>

                  {/* Métricas de Liquidación y Premios (Solo lectura · Fase 4) */}
                  <div
                    data-testid="admin-settlement-metrics"
                    className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
                  >
                    <div className="rounded-xl border border-gold-edge/40 bg-gold-light/40 p-3">
                      <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                        Ganador oficial
                      </span>
                      <span
                        data-testid="admin-round-revealed-winner"
                        className="mt-0.5 block text-base font-black text-petrol tabular-nums"
                      >
                        {roundSummary.round.revealedWinningNumber !== null
                          ? `#${roundSummary.round.revealedWinningNumber}`
                          : 'Secreto (en curso)'}
                      </span>
                    </div>

                    <div className="rounded-xl border border-ivory-border bg-ivory p-3">
                      <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                        Tickets ganadores
                      </span>
                      <span
                        data-testid="admin-round-winning-tickets"
                        className="mt-0.5 block text-base font-extrabold text-petrol tabular-nums"
                      >
                        {roundSummary.settlementMetrics.winningTicketsCount}
                      </span>
                      <span
                        data-testid="admin-round-pending-tickets"
                        className="text-[10px] font-bold text-petrol-muted tabular-nums"
                      >
                        Pendientes:{' '}
                        {roundSummary.settlementMetrics.pendingTicketsCount}
                      </span>
                    </div>

                    <div className="rounded-xl border border-ivory-border bg-ivory p-3">
                      <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                        Total esperado
                      </span>
                      <span
                        data-testid="admin-round-expected-payout"
                        className="mt-0.5 block text-base font-extrabold text-petrol tabular-nums"
                      >
                        {roundSummary.settlementMetrics.expectedTotalPayout}{' '}
                        <span className="text-xs font-bold">monedas</span>
                      </span>
                    </div>

                    <div className="rounded-xl border border-mint-border bg-mint-soft p-3">
                      <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                        Total acreditado
                      </span>
                      <span
                        data-testid="admin-round-credited-payout"
                        className="mt-0.5 block text-base font-extrabold text-forest tabular-nums"
                      >
                        {roundSummary.settlementMetrics.creditedTotalPayout}{' '}
                        <span className="text-xs font-bold">monedas</span>
                      </span>
                    </div>
                  </div>

                  {/* Incidencias de revelación o liquidación (Solo lectura para el administrador) */}
                  {(roundSummary.settlementMetrics.hasIncident ||
                    roundSummary.incidents.length > 0) && (
                    <div
                      role="alert"
                      data-testid="admin-round-incidents"
                      className="rounded-xl border border-rose-400/50 bg-rose-500/15 p-3.5 text-xs text-rose-200 space-y-2"
                    >
                      <div className="flex items-center gap-2 font-extrabold">
                        <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                        <span>
                          Incidencias registradas en verificación o liquidación
                        </span>
                      </div>
                      {roundSummary.settlementMetrics.incidentReason && (
                        <p className="font-bold">
                          Ronda {roundSummary.round.publicCode}:{' '}
                          {roundSummary.settlementMetrics.incidentReason}
                        </p>
                      )}
                      {roundSummary.incidents.map((inc) => (
                        <div
                          key={inc.publicCode}
                          className="rounded-lg border border-rose-400/40 bg-[#0A162D]/80 px-2.5 py-1.5 text-[11px]"
                        >
                          <strong className="tabular-nums">
                            {inc.publicCode}
                          </strong>{' '}
                          ({formatDateTime(inc.closesAt)}):{' '}
                          <span>
                            {inc.incidentReason || 'Incidencia de verificación'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <RoundVerifierDialog
                    open={adminVerifierOpen}
                    onOpenChange={setAdminVerifierOpen}
                    target={adminVerifierTarget}
                  />

                  {/* Filtro para ver solo números con jugadas o los 100 números */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-petrol">
                      Exposición por número (1 al 100)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setShowOnlyWageredNumbers((prev) => !prev)
                      }
                      className="min-h-[38px] rounded-xl border border-ivory-border bg-ivory px-3 py-1 text-xs font-extrabold text-forest hover:bg-mint-soft"
                    >
                      {showOnlyWageredNumbers
                        ? 'Mostrar los 100 números'
                        : 'Mostrar solo con apuestas'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-5">
                    {roundSummary.exposureByNumber
                      .filter(
                        (item) =>
                          !showOnlyWageredNumbers || item.ticketCount > 0,
                      )
                      .map((item) => {
                        const hasBets = item.ticketCount > 0;
                        return (
                          <div
                            key={item.number}
                            data-testid={`admin-exposure-num-${item.number}`}
                            className={`rounded-xl border p-2.5 text-xs tabular-nums ${
                              hasBets
                                ? 'border-mint-border bg-mint-soft text-petrol'
                                : 'border-ivory-border bg-ivory/60 text-petrol-soft'
                            }`}
                          >
                            <div className="flex items-center justify-between font-extrabold">
                              <span className="text-sm text-petrol">
                                #{item.number}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] ${
                                  hasBets
                                    ? 'bg-mint text-forest'
                                    : 'bg-[#0A162D]/95 text-petrol-soft'
                                }`}
                              >
                                {item.ticketCount} tk
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] font-bold">
                              Apostado: <strong>{item.totalAmount}</strong>
                            </p>
                            <p className="text-[11px] font-extrabold text-forest">
                              Premio: {item.potentialPayout}
                            </p>
                          </div>
                        );
                      })}
                  </div>
                </>
              )}
            </section>
          )}

          {/* ==================== SECCIÓN: LÍMITES DE APUESTA POR NÚMERO ==================== */}
          {activeTab === 'LIMITES' && isAdmin && (
            <section
              aria-label="Gestión de límites de apuesta por número"
              className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-4 sm:p-5 shadow-card space-y-6"
            >
              {/* Header */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-400">
                      <Sliders className="h-3 w-3" />
                      Reglas de Mesa
                    </span>
                    {numberLimitsData?.activeRoundCode && (
                      <span className="rounded-full border border-mint-border bg-mint px-2.5 py-0.5 text-[11px] font-extrabold text-forest">
                        Ronda activa: {numberLimitsData.activeRoundCode}
                      </span>
                    )}
                  </div>
                  <h1 className="mt-1.5 text-base sm:text-lg font-black text-white flex items-center gap-2">
                    Límites de Apuesta por Número
                  </h1>
                  <p className="text-xs text-petrol-muted">
                    Establece el importe máximo de monedas permitido para un número específico o para toda la mesa. Al completarse el cupo, las apuestas a ese número se rechazan automáticamente.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => loadNumberLimits(selectedRoundCodeFilter)}
                  disabled={isLoadingNumberLimits}
                  className="flex items-center gap-1.5 self-start sm:self-auto"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isLoadingNumberLimits ? 'animate-spin' : ''}`}
                  />
                  <span>Actualizar</span>
                </Button>
              </div>

              {/* Status summary cards */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-white/5 bg-[#030B1B]/80 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Límite General
                  </p>
                  <p className="mt-1 text-base sm:text-lg font-black text-[#FFC83D]">
                    {numberLimitsData && numberLimitsData.defaultLimit > 0
                      ? `${numberLimitsData.defaultLimit.toLocaleString()} monedas`
                      : 'Sin límite'}
                  </p>
                  <p className="text-[10px] text-slate-500">Por defecto para cada número</p>
                </div>
                <div className="rounded-xl border border-white/5 bg-[#030B1B]/80 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Límites Específicos
                  </p>
                  <p className="mt-1 text-base sm:text-lg font-black text-[#16E69A]">
                    {numberLimitsData?.items?.filter((n: AdminNumberLimitItem) => n.isCustom).length || 0} números
                  </p>
                  <p className="text-[10px] text-slate-500">Con tope personalizado</p>
                </div>
                <div className="rounded-xl border border-white/5 bg-[#030B1B]/80 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Números Saturados
                  </p>
                  <p className="mt-1 text-base sm:text-lg font-black text-rose-400">
                    {numberLimitsData?.saturatedCount ?? 0} agotados
                  </p>
                  <p className="text-[10px] text-slate-500">En la ronda activa</p>
                </div>
                <div className="rounded-xl border border-white/5 bg-[#030B1B]/80 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Total Monedas Ronda
                  </p>
                  <p className="mt-1 text-base sm:text-lg font-black text-white">
                    {(numberLimitsData?.items?.reduce((acc: number, n: AdminNumberLimitItem) => acc + n.currentWagered, 0) || 0).toLocaleString()}
                  </p>
                  <p className="text-[10px] text-slate-500">Apostadas en 100 números</p>
                </div>
              </div>

              {/* Controles de Configuración */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Tarjeta 1: Configurar límite por número específico */}
                <div className="rounded-xl border border-white/10 bg-[#030B1B]/70 p-4 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-extrabold text-white flex items-center gap-1.5">
                      <CircleDot className="h-4 w-4 text-[#FFC83D]" />
                      Límite por Número Específico
                    </h2>
                    <span className="text-[11px] text-slate-400">Ej: Máx 500 al #85</span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Define la cantidad máxima de monedas que pueden apostarse a un número específico en la ronda.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-300 block mb-1">
                        Número (1 al 100)
                      </label>
                      <Input
                        type="number"
                        min="1"
                        max="100"
                        placeholder="Ej. 85"
                        value={specificNumberInput}
                        onChange={(e) => setSpecificNumberInput(e.target.value)}
                        className="h-10 text-center font-black text-lg bg-[#0A162D] text-white border-white/15"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-300 block mb-1">
                        Límite en monedas
                      </label>
                      <Input
                        type="number"
                        min="1"
                        placeholder="Ej. 500 (vacío = sin límite)"
                        value={specificLimitInput}
                        onChange={(e) => setSpecificLimitInput(e.target.value)}
                        className="h-10 text-center font-black text-lg bg-[#0A162D] text-[#FFC83D] border-white/15"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      type="button"
                      onClick={handleSaveSpecificNumberLimit}
                      disabled={isSavingNumberLimits || !specificNumberInput}
                      className="btn-gold-polished font-black text-xs px-4 py-2"
                    >
                      {isSavingNumberLimits ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        `Guardar Límite para #${specificNumberInput || '?'}`
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => handleRemoveSpecificNumberLimit(parseInt(specificNumberInput, 10))}
                      disabled={isSavingNumberLimits || !specificNumberInput}
                      className="font-bold text-xs border border-white/15 text-slate-300 hover:text-white"
                    >
                      Remover Límite
                    </Button>
                  </div>
                </div>

                {/* Tarjeta 2: Límite general por defecto */}
                <div className="rounded-xl border border-white/10 bg-[#030B1B]/70 p-4 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-extrabold text-white flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-[#16E69A]" />
                      Límite General por Defecto
                    </h2>
                    <span className="text-[11px] text-slate-400">Aplica a toda la mesa</span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Aplica como tope a cada uno de los 100 números, excepto a los que tengan un límite específico asignado.
                  </p>
                  <div>
                    <label className="text-[11px] font-bold text-slate-300 block mb-1">
                      Límite general por defecto (monedas)
                    </label>
                    <Input
                      type="number"
                      min="1"
                      placeholder="Ej. 1000 (o vacío para ilimitado)"
                      value={defaultLimitInput}
                      onChange={(e) => setDefaultLimitInput(e.target.value)}
                      className="h-10 text-center font-black text-lg bg-[#0A162D] text-[#16E69A] border-white/15"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      type="button"
                      onClick={handleSaveDefaultLimit}
                      disabled={isSavingNumberLimits}
                      className="btn-gold-polished font-black text-xs px-4 py-2"
                    >
                      {isSavingNumberLimits ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        'Guardar Límite General'
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={handleClearAllNumberLimits}
                      disabled={isSavingNumberLimits}
                      className="font-bold text-xs border border-rose-500/30 text-rose-300 hover:bg-rose-500/10"
                    >
                      Restablecer Todos los Límites
                    </Button>
                  </div>
                </div>
              </div>

              {/* Filtros y visualización de la cuadrícula de 100 números */}
              <div className="space-y-3 pt-2">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-black text-white">
                      Cuadrícula de Números (1 al 100)
                    </h2>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-slate-300">
                      100 casillas
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-36 sm:w-44">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                      <Input
                        type="text"
                        placeholder="Buscar #..."
                        value={limitsSearchFilter}
                        onChange={(e) => setLimitsSearchFilter(e.target.value)}
                        className="h-8 pl-8 text-xs bg-[#030B1B] text-white border-white/15"
                      />
                    </div>
                    <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#030B1B] p-1 text-xs">
                      <button
                        type="button"
                        onClick={() => setLimitsStatusFilter('TODOS')}
                        className={`rounded px-2 py-1 font-bold transition-all ${
                          limitsStatusFilter === 'TODOS'
                            ? 'bg-[#FFC83D] text-[#030B1B]'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Todos
                      </button>
                      <button
                        type="button"
                        onClick={() => setLimitsStatusFilter('SATURADOS')}
                        className={`rounded px-2 py-1 font-bold transition-all ${
                          limitsStatusFilter === 'SATURADOS'
                            ? 'bg-rose-500 text-white'
                            : 'text-rose-400 hover:text-white'
                        }`}
                      >
                        🚫 Saturados
                      </button>
                      <button
                        type="button"
                        onClick={() => setLimitsStatusFilter('CON_LIMITE')}
                        className={`rounded px-2 py-1 font-bold transition-all ${
                          limitsStatusFilter === 'CON_LIMITE'
                            ? 'bg-[#16E69A] text-[#030B1B]'
                            : 'text-emerald-400 hover:text-white'
                        }`}
                      >
                        Con Límite
                      </button>
                      <button
                        type="button"
                        onClick={() => setLimitsStatusFilter('CON_APUESTAS')}
                        className={`rounded px-2 py-1 font-bold transition-all ${
                          limitsStatusFilter === 'CON_APUESTAS'
                            ? 'bg-[#103C80] text-white'
                            : 'text-blue-300 hover:text-white'
                        }`}
                      >
                        Con Apuestas
                      </button>
                    </div>
                  </div>
                </div>

                {/* 100 Casillas */}
                {isLoadingNumberLimits ? (
                  <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                    <Loader2 className="h-8 w-8 animate-spin text-[#FFC83D]" />
                    <p className="mt-2 text-xs font-semibold">Cargando límites y apuestas de la mesa...</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-10">
                    {numberLimitsData?.items
                      ?.filter((item: AdminNumberLimitItem) => {
                        if (limitsSearchFilter.trim()) {
                          const query = limitsSearchFilter.trim();
                          if (!String(item.number).includes(query)) return false;
                        }
                        if (limitsStatusFilter === 'SATURADOS') return item.isReached;
                        if (limitsStatusFilter === 'CON_LIMITE') return item.isCustom || item.limit > 0;
                        if (limitsStatusFilter === 'CON_APUESTAS') return item.currentWagered > 0;
                        return true;
                      })
                      .map((item: AdminNumberLimitItem) => {
                        const isSaturated = item.isReached;
                        const hasCustomLimit = item.isCustom;
                        const hasBets = item.currentWagered > 0;
                        const percent = item.percent ?? 0;

                        return (
                          <div
                            key={item.number}
                            onClick={() => {
                              setSpecificNumberInput(String(item.number));
                              if (item.limit > 0) {
                                setSpecificLimitInput(String(item.limit));
                              } else {
                                setSpecificLimitInput('');
                              }
                            }}
                            className={`group relative cursor-pointer rounded-xl border p-2.5 transition-all hover:scale-[1.02] ${
                              isSaturated
                                ? 'border-rose-500/80 bg-rose-950/30 shadow-[0_0_15px_rgba(244,63,94,0.2)]'
                                : hasBets
                                ? 'border-[#3B69B0]/50 bg-[#0A162D] hover:border-[#FFC83D]/60'
                                : 'border-white/5 bg-[#030B1B]/70 hover:border-white/20'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span
                                className={`text-sm font-black tabular-nums ${
                                  isSaturated
                                    ? 'text-rose-400'
                                    : hasCustomLimit
                                    ? 'text-[#FFC83D]'
                                    : 'text-white'
                                }`}
                              >
                                #{item.number}
                              </span>
                              {isSaturated ? (
                                <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[9px] font-black text-rose-300">
                                  LLENO
                                </span>
                              ) : hasCustomLimit ? (
                                <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-300">
                                  LÍMITE
                                </span>
                              ) : item.limit > 0 ? (
                                <span className="text-[9px] text-slate-400">
                                  DEF
                                </span>
                              ) : null}
                            </div>

                            {/* Detalle de apuesta y límite */}
                            <div className="mt-1.5 space-y-1">
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="text-slate-400">Apostado:</span>
                                <span className="font-extrabold text-white tabular-nums">
                                  {item.currentWagered}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="text-slate-400">Tope:</span>
                                <span
                                  className={`font-black tabular-nums ${
                                    isSaturated
                                      ? 'text-rose-300'
                                      : item.limit > 0
                                      ? 'text-[#FFC83D]'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {item.limit > 0 ? item.limit : '∞'}
                                </span>
                              </div>

                              {/* Barra de progreso */}
                              {item.limit > 0 ? (
                                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                                  <div
                                    className={`h-full transition-all duration-300 ${
                                      isSaturated
                                        ? 'bg-rose-500'
                                        : percent > 80
                                        ? 'bg-amber-400'
                                        : 'bg-[#16E69A]'
                                    }`}
                                    style={{ width: `${Math.min(100, percent)}%` }}
                                  />
                                </div>
                              ) : null}
                            </div>

                            {/* Hover info tooltip / quick select indicator */}
                            <div className="mt-2 text-center opacity-0 group-hover:opacity-100 transition-opacity">
                              <span className="text-[9px] font-bold text-[#FFC83D] underline">
                                Editar
                              </span>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* ==================== SECCIÓN 2: RETIROS PENDIENTES ==================== */}
          {activeTab === 'RETIROS' && isAdmin && (
            <section
              aria-label="Gestión de retiros"
              className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-4 sm:p-5 shadow-card space-y-4"
            >
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h1 className="text-base font-extrabold text-petrol">
                    Gestión de Retiros
                  </h1>
                  <p className="text-xs font-medium text-petrol-muted">
                    <strong>Confirmar pago</strong> consume la reserva;{' '}
                    <strong>Cancelar retiro</strong> devuelve las monedas al
                    disponible.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {(['PENDIENTE', 'PAGADO', 'CANCELADO'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setWithdrawalsFilter(st);
                        setWithdrawalsPage(1);
                      }}
                      className={`min-h-[44px] rounded-xl px-3 py-1.5 text-xs font-extrabold ${
                        withdrawalsFilter === st
                          ? 'bg-forest text-white'
                          : 'bg-ivory text-petrol-muted border border-ivory-border'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <Dialog
                open={Boolean(resolvingWithdrawal)}
                onOpenChange={(open) => {
                  if (!open) setResolvingWithdrawal(null);
                }}
              >
                <DialogContent>
                  {resolvingWithdrawal && (
                    <form
                      onSubmit={handleResolveWithdrawal}
                      className="space-y-3.5"
                    >
                      <DialogTitle>
                        {resolvingWithdrawal.action === 'PAGAR'
                          ? 'Confirmar pago de retiro'
                          : 'Cancelar retiro reservado'}
                      </DialogTitle>
                      <DialogDescription>
                        Jugador:{' '}
                        <strong>
                          {resolvingWithdrawal.withdrawal.player?.displayName} (
                          {resolvingWithdrawal.withdrawal.player?.publicId})
                        </strong>{' '}
                        · Reserva:{' '}
                        <strong>
                          {resolvingWithdrawal.withdrawal.amount} monedas
                        </strong>
                      </DialogDescription>

                      <div>
                        <label
                          htmlFor="resolve-withdrawal-ref"
                          className="mb-1 block text-xs font-extrabold text-petrol"
                        >
                          {resolvingWithdrawal.action === 'PAGAR'
                            ? 'Referencia de la transferencia realizada'
                            : 'Motivo de la cancelación del retiro'}
                        </label>
                        <Input
                          id="resolve-withdrawal-ref"
                          type="text"
                          placeholder={
                            resolvingWithdrawal.action === 'PAGAR'
                              ? 'Ej: TRANSF-772190'
                              : 'Ej: Solicitud cancelada por el jugador'
                          }
                          value={resolvingWithdrawal.referenceOrReason}
                          onChange={(e) =>
                            setResolvingWithdrawal({
                              ...resolvingWithdrawal,
                              referenceOrReason: e.target.value,
                            })
                          }
                        />
                      </div>

                      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => setResolvingWithdrawal(null)}
                        >
                          Volver
                        </Button>
                        <Button
                          type="submit"
                          variant={
                            resolvingWithdrawal.action === 'PAGAR'
                              ? 'default'
                              : 'danger'
                          }
                          disabled={isSubmittingResolution}
                        >
                          {isSubmittingResolution
                            ? 'Procesando...'
                            : resolvingWithdrawal.action === 'PAGAR'
                              ? `Confirmar pago de ${resolvingWithdrawal.withdrawal.amount} monedas`
                              : `Liberar ${resolvingWithdrawal.withdrawal.amount} monedas al disponible`}
                        </Button>
                      </div>
                    </form>
                  )}
                </DialogContent>
              </Dialog>

              {isLoadingWithdrawals ? (
                <div className="py-8 text-center text-xs font-bold text-petrol-muted">
                  Cargando retiros...
                </div>
              ) : withdrawalsList.length === 0 ? (
                <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-6 text-center text-xs font-bold text-petrol-muted">
                  No hay retiros con estado {withdrawalsFilter}.
                </div>
              ) : (
                <>
                  <div className="divide-y divide-ivory-border">
                    {paginatedWithdrawals.map((w) => (
                    <article
                      key={w.id}
                      className="flex flex-col justify-between gap-3 py-3.5 first:pt-1 last:pb-1 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold text-forest tabular-nums">
                            {w.player?.publicId}
                          </span>
                          <span className="text-sm font-extrabold text-petrol">
                            {w.player?.displayName}
                          </span>
                          <span className="rounded-full border border-gold-edge/40 bg-gold-light px-2.5 py-0.5 text-xs font-extrabold text-petrol tabular-nums">
                            {w.amount} monedas
                          </span>
                        </div>
                        <p className="text-xs font-medium text-petrol-muted">
                          Reservado el {formatDateTime(w.createdAt)} por{' '}
                          <strong>{w.reservedBy?.displayName}</strong> · Ref:{' '}
                          {w.requestReference || '—'}
                        </p>
                        {w.paymentReference && (
                          <p className="text-xs font-bold text-forest">
                            Pagado con ref: {w.paymentReference}
                          </p>
                        )}
                        {w.cancelReason && (
                          <p className="text-xs font-bold text-amber-300">
                            Cancelado: {w.cancelReason}
                          </p>
                        )}
                      </div>

                      {w.status === 'PENDIENTE' && (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="default"
                            size="sm"
                            onClick={() =>
                              setResolvingWithdrawal({
                                withdrawal: w,
                                action: 'PAGAR',
                                referenceOrReason: '',
                                internalNote: '',
                                idempotencyKey:
                                  generateIdempotencyKey('pay-retiro'),
                              })
                            }
                          >
                            Confirmar pago
                          </Button>
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            onClick={() =>
                              setResolvingWithdrawal({
                                withdrawal: w,
                                action: 'CANCELAR',
                                referenceOrReason: '',
                                internalNote: '',
                                idempotencyKey:
                                  generateIdempotencyKey('cancel-retiro'),
                              })
                            }
                          >
                            Cancelar retiro
                          </Button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>

                <Pagination
                  currentPage={withdrawalsPage}
                  totalItems={withdrawalsList.length}
                  pageSize={WITHDRAWALS_PAGE_SIZE}
                  onPageChange={setWithdrawalsPage}
                  itemName="retiros"
                  className="mt-2"
                />
              </>
            )}
            </section>
          )}

          {/* ==================== SECCIÓN 3: HISTORIAL DE OPERACIONES ==================== */}
          {activeTab === 'HISTORIAL' && (
            <section
              aria-label="Historial de operaciones de caja"
              className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-4 sm:p-5 shadow-card space-y-4"
            >
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h1 className="text-base font-extrabold text-petrol">
                    Historial de Operaciones
                  </h1>
                  <p className="text-xs font-medium text-petrol-muted">
                    Auditoría de movimientos, operadores, saldos y referencias.
                  </p>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setAdminMovementsPage(1);
                    loadMovements(movementsFilterId);
                  }}
                  className="flex gap-2"
                >
                  <Input
                    type="text"
                    placeholder="Filtrar ID (BL-...)"
                    value={movementsFilterId}
                    onChange={(e) =>
                      setMovementsFilterId(e.target.value.toUpperCase())
                    }
                    className="h-11 text-xs uppercase font-extrabold"
                  />
                  <Button type="submit" variant="secondary" size="sm">
                    Filtrar
                  </Button>
                </form>
              </div>

              {isLoadingMovements ? (
                <div className="py-8 text-center text-xs font-bold text-petrol-muted">
                  Cargando historial...
                </div>
              ) : movementsList.length === 0 ? (
                <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-6 text-center text-xs font-bold text-petrol-muted">
                  No hay operaciones registradas con este filtro.
                </div>
              ) : (
                <>
                  <div className="divide-y divide-ivory-border">
                    {paginatedAdminMovements.map((m) => (
                    <article
                      key={m.id}
                      className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-forest tabular-nums">
                            {m.player?.publicId}
                          </span>
                          <span className="font-extrabold text-petrol">
                            {m.concept}
                          </span>
                        </div>
                        <p className="font-medium text-petrol-muted">
                          Jugador: <strong>{m.player?.displayName}</strong> ·
                          Operador: <strong>{m.operator?.displayName}</strong>
                        </p>
                        <p className="text-[11px] font-medium text-petrol-soft">
                          {formatDateTime(m.createdAt)} · Ref:{' '}
                          <strong className="text-petrol">{m.reference}</strong>
                        </p>
                        {m.internalNote && (
                          <p className="mt-1 rounded-lg bg-ivory px-2.5 py-1 text-[11px] font-semibold text-petrol-muted">
                            Nota: {m.internalNote}
                          </p>
                        )}
                      </div>

                      <div className="shrink-0 text-right space-y-0.5">
                        <span className="block text-sm font-extrabold text-petrol tabular-nums">
                          {m.amount}
                        </span>
                        <span className="inline-block rounded-full border border-mint-border bg-mint px-2 py-0.5 text-[10px] font-extrabold text-forest">
                          {m.status}
                        </span>
                        <span className="block text-[10px] font-bold text-petrol-soft tabular-nums">
                          Disp: {m.balanceBefore} → {m.balanceAfter}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>

                <Pagination
                  currentPage={adminMovementsPage}
                  totalItems={movementsList.length}
                  pageSize={ADMIN_MOVEMENTS_PAGE_SIZE}
                  onPageChange={setAdminMovementsPage}
                  itemName="operaciones"
                  className="mt-2"
                />
              </>
            )}
            </section>
          )}

          {/* ==================== SECCIÓN: TRANSFERENCIAS ENTRE JUGADORES (P2P) ==================== */}
          {activeTab === 'TRANSFERENCIAS' && (
            <section
              aria-label="Auditoría de transferencias entre jugadores"
              className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-4 sm:p-5 shadow-card space-y-4"
            >
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h1 className="text-base font-extrabold text-petrol flex items-center gap-2">
                    <Send className="h-4 w-4 text-forest" />
                    Historial de Transferencias P2P
                  </h1>
                  <p className="text-xs font-medium text-petrol-muted">
                    Auditoría de envíos de monedas entre jugadores: emisor, receptor, monto, fecha y mensaje.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    loadAdminTransfers(transfersPage, transfersAppliedSearch)
                  }
                  disabled={isLoadingTransfers}
                >
                  <RefreshCw
                    className={`h-4 w-4 text-forest ${isLoadingTransfers ? 'animate-spin' : ''}`}
                  />
                  <span>Actualizar</span>
                </Button>
              </div>

              {/* 3 Métricas clave globales */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-mint-border bg-mint/50 p-3.5">
                  <span className="block text-[11px] font-black uppercase tracking-wider text-forest">
                    Transferido Hoy
                  </span>
                  <span className="mt-1 block text-2xl font-black text-petrol tabular-nums">
                    {transfersData?.stats?.totalAmountToday ?? 0}{' '}
                    <span className="text-xs font-bold text-petrol-muted">monedas</span>
                  </span>
                </div>

                <div className="rounded-xl border border-gold-edge/60 bg-gold-light/50 p-3.5">
                  <span className="block text-[11px] font-black uppercase tracking-wider text-amber-300">
                    Total Acumulado
                  </span>
                  <span className="mt-1 block text-2xl font-black text-petrol tabular-nums">
                    {transfersData?.stats?.totalAmountAllTime ?? 0}{' '}
                    <span className="text-xs font-bold text-petrol-muted">monedas</span>
                  </span>
                </div>

                <div className="rounded-xl border border-ivory-border bg-ivory p-3.5">
                  <span className="block text-[11px] font-black uppercase tracking-wider text-petrol-muted">
                    Total Operaciones
                  </span>
                  <span className="mt-1 block text-2xl font-black text-forest tabular-nums">
                    {transfersData?.stats?.totalTransfersAllTime ?? 0}{' '}
                    <span className="text-xs font-bold text-petrol-muted">envíos</span>
                  </span>
                </div>
              </div>

              {/* Buscador por ID de usuario */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setTransfersAppliedSearch(transfersSearchInput.trim().toUpperCase());
                  setTransfersPage(1);
                  loadAdminTransfers(1, transfersSearchInput.trim().toUpperCase());
                }}
                className="flex flex-wrap gap-2 pt-1"
              >
                <div className="flex-1 min-w-[200px]">
                  <Input
                    type="text"
                    placeholder="Filtrar por ID (ej. BL-G293FS)"
                    value={transfersSearchInput}
                    onChange={(e) =>
                      setTransfersSearchInput(e.target.value.toUpperCase())
                    }
                    className="h-11 text-xs uppercase font-extrabold"
                  />
                </div>
                <Button type="submit" variant="secondary" size="default">
                  <Search className="h-4 w-4 mr-1 text-forest" />
                  <span>Buscar</span>
                </Button>
                {transfersAppliedSearch && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="default"
                    onClick={() => {
                      setTransfersSearchInput('');
                      setTransfersAppliedSearch('');
                      setTransfersPage(1);
                      loadAdminTransfers(1, '');
                    }}
                  >
                    <span>Limpiar filtro</span>
                  </Button>
                )}
              </form>

              {/* Lista y Tarjetas de transferencias */}
              {isLoadingTransfers ? (
                <div className="py-12 text-center text-xs font-bold text-petrol-muted flex flex-col items-center justify-center gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-forest" />
                  <span>Cargando historial de transferencias...</span>
                </div>
              ) : !transfersData || transfersData.transfers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-8 text-center text-xs font-bold text-petrol-muted space-y-1">
                  <Send className="h-8 w-8 mx-auto text-petrol-muted/40 mb-2" />
                  <p className="text-sm font-extrabold text-petrol">
                    {transfersAppliedSearch
                      ? `No se encontraron transferencias asociadas a "${transfersAppliedSearch}".`
                      : 'No se han registrado transferencias entre jugadores aún.'}
                  </p>
                  <p className="text-xs text-petrol-muted">
                    Los envíos de monedas que realicen los jugadores aparecerán aquí en tiempo real.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="divide-y divide-ivory-border">
                    {transfersData.transfers.map((t) => (
                      <article
                        key={t.id}
                        className="py-3.5 first:pt-1 last:pb-1 text-xs space-y-2"
                      >
                        {/* Fila principal: Emisor -> Receptor y Monto */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {/* Emisor */}
                            <div className="flex items-center gap-1.5 rounded-xl border border-ivory-border bg-ivory-warm px-2.5 py-1">
                              <span className="text-[10px] font-black uppercase text-petrol-muted">De:</span>
                              <strong className="text-petrol font-black">{t.sender?.displayName ?? 'Jugador'}</strong>
                              <span className="font-extrabold text-forest tabular-nums text-[11px]">
                                ({t.sender?.publicId ?? '—'})
                              </span>
                            </div>

                            <ChevronRight className="h-4 w-4 text-forest shrink-0" />

                            {/* Receptor */}
                            <div className="flex items-center gap-1.5 rounded-xl border border-mint-border bg-mint px-2.5 py-1">
                              <span className="text-[10px] font-black uppercase text-forest">Para:</span>
                              <strong className="text-petrol font-black">{t.recipient?.displayName ?? 'Jugador'}</strong>
                              <span className="font-extrabold text-forest tabular-nums text-[11px]">
                                ({t.recipient?.publicId ?? '—'})
                              </span>
                            </div>
                          </div>

                          {/* Monto de monedas */}
                          <div className="shrink-0 flex items-center gap-1.5 self-end sm:self-auto">
                            <span className="rounded-full border border-gold-edge bg-gold-light px-3 py-1 text-sm font-black text-petrol tabular-nums">
                              {t.amount} monedas
                            </span>
                          </div>
                        </div>

                        {/* Mensaje adjunto (si lo tiene) */}
                        {t.message && (
                          <div className="rounded-xl border border-ivory-border bg-ivory px-3 py-1.5 text-xs text-petrol-muted italic">
                            Mensaje: <strong className="not-italic text-petrol font-medium">"{t.message}"</strong>
                          </div>
                        )}

                        {/* Pie: Fecha/Hora y código de auditoría */}
                        <div className="flex items-center justify-between text-[11px] font-bold text-petrol-soft">
                          <span>{formatDateTime(t.createdAt)}</span>
                          <span className="tabular-nums">ID: {t.id}</span>
                        </div>
                      </article>
                    ))}
                  </div>

                  {/* Paginación */}
                  {(transfersData.totalPages ?? 1) > 1 && (
                    <div className="flex items-center justify-between border-t border-ivory-border pt-3">
                      <span className="text-xs font-bold text-petrol-muted">
                        Página {transfersData.page} de {transfersData.totalPages} (
                        {transfersData.totalCount} en total)
                      </span>
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={transfersPage <= 1 || isLoadingTransfers}
                          onClick={() => {
                            const newPage = transfersPage - 1;
                            setTransfersPage(newPage);
                            loadAdminTransfers(newPage, transfersAppliedSearch);
                          }}
                        >
                          <ChevronLeft className="h-4 w-4 mr-1" />
                          <span>Anterior</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={
                            transfersPage >= (transfersData.totalPages ?? 1) ||
                            isLoadingTransfers
                          }
                          onClick={() => {
                            const newPage = transfersPage + 1;
                            setTransfersPage(newPage);
                            loadAdminTransfers(newPage, transfersAppliedSearch);
                          }}
                        >
                          <span>Siguiente</span>
                          <ChevronRight className="h-4 w-4 ml-1" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* ==================== SECCIÓN 4: DIRECTORIO DE JUGADORES ==================== */}
          {activeTab === 'DIRECTORIO' && isAdmin && (
            <section
              aria-label="Directorio completo de jugadores"
              className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-4 sm:p-5 shadow-card space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h1 className="text-base font-extrabold text-petrol">
                    Jugadores registrados (
                    <span
                      data-testid="admin-total-players"
                      className="text-forest tabular-nums"
                    >
                      {directory?.totalRegisteredPlayers ?? '—'}
                    </span>
                    )
                  </h1>
                  <p className="text-xs font-medium text-petrol-muted">
                    Selecciona cualquier cuenta para cargarla en Caja.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => loadDirectory(dirPage, dirAppliedSearch)}
                  disabled={isLoadingDirectory}
                >
                  <RefreshCw
                    className={`h-4 w-4 text-forest ${isLoadingDirectory ? 'animate-spin' : ''}`}
                  />
                  <span>Actualizar</span>
                </Button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setDirPage(1);
                  setDirAppliedSearch(dirSearchInput.trim().toUpperCase());
                }}
                className="flex gap-2"
              >
                <Input
                  type="text"
                  placeholder="Buscar por ID público (BL-...)"
                  value={dirSearchInput}
                  onChange={(e) =>
                    setDirSearchInput(e.target.value.toUpperCase())
                  }
                  className="uppercase font-extrabold"
                />
                <Button type="submit" variant="default" className="shrink-0">
                  <Search className="h-4 w-4" />
                  <span>Buscar</span>
                </Button>
              </form>

              {isLoadingDirectory ? (
                <div className="py-8 text-center text-xs font-bold text-petrol-muted">
                  Cargando jugadores...
                </div>
              ) : directory && directory.players.length > 0 ? (
                <div className="divide-y divide-ivory-border">
                  {directory.players.map((p) => (
                    <article
                      key={p.id}
                      data-testid={`player-row-${p.publicId}`}
                      className="flex flex-col justify-between gap-2.5 py-3.5 first:pt-1 last:pb-1 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold text-forest tabular-nums">
                            {p.publicId}
                          </span>
                          <span className="text-sm font-extrabold text-petrol">
                            {p.displayName}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                              p.status === 'ACTIVO'
                                ? 'bg-mint text-forest border border-mint-border'
                                : 'bg-rose-500/15 text-rose-300 border border-rose-400/40'
                            }`}
                          >
                            {p.status}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-petrol-muted tabular-nums">
                          Disponible: <strong className="text-petrol">{p.balance}</strong>{' '}
                          · Reservado: <strong className="text-forest">{p.reservedBalance}</strong>{' '}
                          · Alta: {formatShortDate(p.createdAt)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setSelectedPlayerDetail(p);
                            setPlayerBlockReason('');
                          }}
                        >
                          <Eye className="h-4 w-4" />
                          <span>Detalles</span>
                        </Button>
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          onClick={() => {
                            setActiveTab('CAJA');
                            setLookupInput(p.publicId);
                            handleLookupPlayer(undefined, p.publicId);
                          }}
                        >
                          <Coins className="h-4 w-4" />
                          <span>Abrir en Caja</span>
                        </Button>
                        <CopyPlayerIdButton
                          publicId={p.publicId}
                          label="Copiar"
                        />
                      </div>
                    </article>
                  ))}

                  {directory.totalPages > 1 && (
                    <Pagination
                      currentPage={directory.page}
                      totalItems={directory.matchingCount}
                      pageSize={directory.pageSize}
                      onPageChange={setDirPage}
                      itemName="jugadores"
                      className="mt-3"
                    />
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-6 text-center text-xs font-bold text-petrol-muted">
                  No se encontraron jugadores.
                </div>
              )}

              {/* Modal de Detalles y Bloqueo / Suspensión de Jugador */}
              <Dialog
                open={Boolean(selectedPlayerDetail)}
                onOpenChange={(open) => {
                  if (!open) {
                    setSelectedPlayerDetail(null);
                    setPlayerBlockReason('');
                  }
                }}
              >
                <DialogContent className="max-w-md w-full">
                  <DialogTitle className="flex items-center gap-2 text-base font-extrabold text-petrol">
                    <Users className="h-5 w-5 text-forest shrink-0" />
                    <span>Detalles del Jugador</span>
                  </DialogTitle>
                  <DialogDescription className="text-xs text-petrol-muted">
                    Información detallada de la cuenta y gestión de acceso o suspensión a la plataforma.
                  </DialogDescription>

                  {selectedPlayerDetail && (
                    <div className="mt-3 space-y-4">
                      {/* Ficha del Jugador */}
                      <div className="rounded-xl border border-ivory-border/70 bg-[#0A162D] p-3.5 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-extrabold text-petrol truncate">
                              {selectedPlayerDetail.displayName}
                            </p>
                            <p className="text-xs text-petrol-muted truncate">
                              {selectedPlayerDetail.email}
                            </p>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-black shrink-0 ${
                              selectedPlayerDetail.status === 'ACTIVO'
                                ? 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                                : 'border border-rose-500/30 bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {selectedPlayerDetail.status === 'ACTIVO' ? 'ACTIVO' : 'SUSPENDIDO'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-ivory-border/40 text-xs">
                          <span className="text-petrol-muted font-semibold">ID Público:</span>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-forest">
                              {selectedPlayerDetail.publicId}
                            </span>
                            <CopyPlayerIdButton
                              publicId={selectedPlayerDetail.publicId}
                              label="Copiar"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-ivory-border/40">
                          <div className="rounded-lg bg-navy/60 p-2.5 border border-ivory-border/30">
                            <span className="text-[10px] text-petrol-muted block font-semibold">
                              Saldo Disponible
                            </span>
                            <span className="text-sm font-black text-forest tabular-nums">
                              {selectedPlayerDetail.balance.toLocaleString()}{' '}
                              <span className="text-[10px] text-petrol-muted font-normal">monedas</span>
                            </span>
                          </div>
                          <div className="rounded-lg bg-navy/60 p-2.5 border border-ivory-border/30">
                            <span className="text-[10px] text-petrol-muted block font-semibold">
                              Saldo Reservado
                            </span>
                            <span className="text-sm font-black text-amber-400 tabular-nums">
                              {selectedPlayerDetail.reservedBalance.toLocaleString()}{' '}
                              <span className="text-[10px] text-petrol-muted font-normal">monedas</span>
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-1 text-[11px] text-petrol-muted font-medium">
                          <span>Fecha de registro:</span>
                          <span>
                            {new Date(selectedPlayerDetail.createdAt).toLocaleDateString('es-ES', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        </div>
                      </div>

                      {/* Control de Suspensión / Bloqueo */}
                      <div
                        className={`rounded-xl border p-3.5 space-y-2.5 ${
                          selectedPlayerDetail.status === 'ACTIVO'
                            ? 'border-rose-500/30 bg-rose-950/20'
                            : 'border-emerald-500/30 bg-emerald-950/20'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {selectedPlayerDetail.status === 'ACTIVO' ? (
                            <Ban className="h-4 w-4 text-rose-400 shrink-0" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                          )}
                          <h4 className="text-xs font-black text-petrol">
                            {selectedPlayerDetail.status === 'ACTIVO'
                              ? 'Suspender y bloquear acceso'
                              : 'Cuenta actualmente suspendida'}
                          </h4>
                        </div>

                        <p className="text-[11px] text-petrol-muted leading-relaxed">
                          {selectedPlayerDetail.status === 'ACTIVO'
                            ? 'Al suspender la cuenta, se cerrarán todas sus sesiones abiertas inmediatamente y el jugador no podrá ingresar a la app con su correo y contraseña.'
                            : 'El jugador no puede ingresar a la app. Al reactivarlo, podrá volver a iniciar sesión con sus credenciales.'}
                        </p>

                        {selectedPlayerDetail.status === 'ACTIVO' && (
                          <div>
                            <label
                              htmlFor="block-reason-input"
                              className="mb-1 block text-[11px] font-bold text-petrol-muted"
                            >
                              Motivo del bloqueo (opcional):
                            </label>
                            <Input
                              id="block-reason-input"
                              type="text"
                              placeholder="Ej: Infracción de normas o prevención"
                              value={playerBlockReason}
                              onChange={(e) => setPlayerBlockReason(e.target.value)}
                              className="text-xs bg-navy/80 border-ivory-border/60"
                            />
                          </div>
                        )}

                        <div className="pt-1">
                          {selectedPlayerDetail.status === 'ACTIVO' ? (
                            <Button
                              type="button"
                              variant="danger"
                              className="w-full justify-center bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md shadow-rose-950/50"
                              disabled={isUpdatingPlayerStatus}
                              onClick={() =>
                                handleTogglePlayerStatus(
                                  selectedPlayerDetail.publicId,
                                  'ACTIVO',
                                  playerBlockReason,
                                )
                              }
                            >
                              {isUpdatingPlayerStatus ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Ban className="h-4 w-4" />
                              )}
                              <span>
                                {isUpdatingPlayerStatus
                                  ? 'Suspendiendo...'
                                  : 'Suspender y Cerrar Sesiones'}
                              </span>
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              className="w-full justify-center bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-md shadow-emerald-950/50"
                              disabled={isUpdatingPlayerStatus}
                              onClick={() =>
                                handleTogglePlayerStatus(
                                  selectedPlayerDetail.publicId,
                                  'BLOQUEADO',
                                )
                              }
                            >
                              {isUpdatingPlayerStatus ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4" />
                              )}
                              <span>
                                {isUpdatingPlayerStatus
                                  ? 'Reactivando...'
                                  : 'Reactivar Cuenta de Jugador'}
                              </span>
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Acciones del Modal */}
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-ivory-border/40">
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          onClick={() => {
                            const pid = selectedPlayerDetail.publicId;
                            setSelectedPlayerDetail(null);
                            setActiveTab('CAJA');
                            setLookupInput(pid);
                            handleLookupPlayer(undefined, pid);
                          }}
                        >
                          <Coins className="h-4 w-4" />
                          <span>Abrir en Caja</span>
                        </Button>

                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setSelectedPlayerDetail(null);
                            setPlayerBlockReason('');
                          }}
                        >
                          Cerrar
                        </Button>
                      </div>
                    </div>
                  )}
                </DialogContent>
              </Dialog>
            </section>
          )}

          {/* ==================== SECCIÓN 5: PERSONAL Y LÍMITES ==================== */}
          {activeTab === 'PERSONAL' && isAdmin && (
            <div className="space-y-4">
              {/* Tarjeta de Sesión del Administrador Actual + Botón Agregar Usuario */}
              <section
                aria-label="Perfil del administrador activo"
                className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-4 sm:p-5 shadow-card"
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-forest/40 bg-mint/20 text-forest shadow-md">
                      <ShieldCheck className="h-6 w-6 text-forest" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-petrol">
                          {user?.displayName || 'Administrador'}
                        </span>
                        <span className="rounded-full border border-forest/30 bg-mint px-2 py-0.5 text-[10px] font-black text-forest">
                          {user?.role || 'ADMINISTRADOR'}
                        </span>
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black text-emerald-300">
                          ACTIVO
                        </span>
                      </div>
                      <p className="text-xs text-petrol-muted mt-0.5">
                        {user?.email} · ID:{' '}
                        <span className="font-mono font-bold text-forest">{user?.publicId}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-auto">
                    <Button
                      type="button"
                      variant={showCreateStaffForm ? 'secondary' : 'default'}
                      size="sm"
                      onClick={() => setShowCreateStaffForm((prev) => !prev)}
                      className="shadow-sm"
                    >
                      {showCreateStaffForm ? (
                        <>
                          <X className="h-4 w-4" />
                          <span>Cerrar formulario</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="h-4 w-4" />
                          <span>+ Agregar usuario</span>
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </section>

              {/* Formulario colapsable para Crear Cuenta de Personal */}
              {showCreateStaffForm && (
                <section
                  aria-label="Crear cuenta de personal"
                  className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-4 sm:p-5 shadow-card space-y-3.5 animate-in fade-in duration-200"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h1 className="text-base font-extrabold text-petrol">
                        Crear cuenta de personal
                      </h1>
                      <p className="text-xs font-medium text-petrol-muted">
                        Crea moderadores con cupo diario o administradores con
                        confirmación explícita.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCreateStaffForm(false)}
                      className="rounded-lg p-1 text-petrol-muted hover:bg-white/10 hover:text-white"
                      title="Cerrar formulario"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>

                  <form onSubmit={handleCreateStaff} className="space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="staff-name"
                        className="mb-1 block text-xs font-extrabold text-petrol"
                      >
                        Nombre visible
                      </label>
                      <Input
                        id="staff-name"
                        type="text"
                        required
                        placeholder="Ej: Moderador Turno"
                        value={newStaffName}
                        onChange={(e) => setNewStaffName(e.target.value)}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="staff-email"
                        className="mb-1 block text-xs font-extrabold text-petrol"
                      >
                        Correo electrónico
                      </label>
                      <Input
                        id="staff-email"
                        type="email"
                        required
                        placeholder="mod@bolita.online"
                        value={newStaffEmail}
                        onChange={(e) => setNewStaffEmail(e.target.value)}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="staff-password"
                        className="mb-1 block text-xs font-extrabold text-petrol"
                      >
                        Contraseña inicial
                      </label>
                      <Input
                        id="staff-password"
                        type="password"
                        required
                        placeholder="Mínimo 8 caracteres"
                        value={newStaffPassword}
                        onChange={(e) => setNewStaffPassword(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <span className="mb-1 block text-xs font-extrabold text-petrol">
                        Rol asignado
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setNewStaffRole('MODERADOR');
                            setConfirmAdminGrant(false);
                          }}
                          className={`min-h-[44px] rounded-xl border text-xs font-extrabold ${
                            newStaffRole === 'MODERADOR'
                              ? 'border-forest bg-mint text-forest'
                              : 'border-ivory-border bg-ivory text-petrol-muted'
                          }`}
                        >
                          MODERADOR
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewStaffRole('ADMINISTRADOR')}
                          className={`min-h-[44px] rounded-xl border text-xs font-extrabold ${
                            newStaffRole === 'ADMINISTRADOR'
                              ? 'border-gold-edge bg-gold-light text-petrol'
                              : 'border-ivory-border bg-ivory text-petrol-muted'
                          }`}
                        >
                          ADMINISTRADOR
                        </button>
                      </div>
                    </div>

                    {newStaffRole === 'MODERADOR' ? (
                      <div>
                        <label
                          htmlFor="staff-daily-limit"
                          className="mb-1 block text-xs font-extrabold text-petrol"
                        >
                          Cupo diario de recarga (monedas)
                        </label>
                        <Input
                          id="staff-daily-limit"
                          type="text"
                          inputMode="numeric"
                          placeholder="Ej: 10000"
                          value={newStaffLimit}
                          onChange={(e) => setNewStaffLimit(e.target.value)}
                          className="tabular-nums font-extrabold"
                        />
                      </div>
                    ) : (
                      <div className="flex items-center rounded-xl border border-gold-edge/50 bg-gold-light/50 p-3">
                        <label className="flex items-start gap-2.5 text-xs font-semibold text-petrol cursor-pointer">
                          <input
                            type="checkbox"
                            checked={confirmAdminGrant}
                            onChange={(e) =>
                              setConfirmAdminGrant(e.target.checked)
                            }
                            className="mt-0.5 h-4 w-4 rounded border-petrol accent-forest"
                          />
                          <span>
                            Confirmo otorgar control total de caja, retiros y
                            personal como <strong>ADMINISTRADOR</strong>.
                          </span>
                        </label>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setShowCreateStaffForm(false)}
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="submit"
                      variant="default"
                      disabled={isCreatingStaff}
                    >
                      <UserPlus className="h-4 w-4" />
                      <span>
                        {isCreatingStaff
                          ? 'Creando...'
                          : 'Crear cuenta de personal'}
                      </span>
                    </Button>
                  </div>
                </form>
              </section>
            )}

              <section
                aria-label="Personal registrado y cupos diarios"
                className="rounded-2xl border border-ivory-border bg-[#0A162D]/95 p-4 sm:p-5 shadow-card space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-extrabold text-petrol">
                    Personal Activo y Cupos Diarios
                  </h2>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={loadStaffMembers}
                    disabled={isLoadingStaff}
                  >
                    <RefreshCw
                      className={`h-4 w-4 text-forest ${isLoadingStaff ? 'animate-spin' : ''}`}
                    />
                    <span>Actualizar</span>
                  </Button>
                </div>

                {isLoadingStaff ? (
                  <div className="py-6 text-center text-xs font-bold text-petrol-muted">
                    Cargando personal...
                  </div>
                ) : (
                  <div className="divide-y divide-ivory-border">
                    {paginatedStaff.map((s) => (
                      <article
                        key={s.id}
                        className="py-3.5 first:pt-1 last:pb-1 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-extrabold text-forest tabular-nums">
                                {s.publicId}
                              </span>
                              <span className="text-sm font-extrabold text-petrol">
                                {s.displayName}
                              </span>
                              <span className="rounded-full border border-mint-border bg-mint px-2 py-0.5 text-[10px] font-extrabold text-forest">
                                {s.role}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                  s.status === 'ACTIVO'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-rose-500/15 text-rose-300'
                                }`}
                              >
                                {s.status}
                              </span>
                            </div>
                            <p className="text-xs font-medium text-petrol-muted">
                              {s.email}
                            </p>
                          </div>

                          {s.id !== user?.id && (
                            <Button
                              type="button"
                              variant={
                                s.status === 'ACTIVO' ? 'danger' : 'secondary'
                              }
                              size="sm"
                              onClick={() => handleToggleStaffStatus(s)}
                            >
                              {s.status === 'ACTIVO' ? 'Bloquear' : 'Reactivar'}
                            </Button>
                          )}
                        </div>

                        {s.role === 'MODERADOR' && (
                          <div className="flex flex-col justify-between gap-2 rounded-xl bg-ivory p-3 sm:flex-row sm:items-center">
                            <div className="text-xs font-bold text-petrol-muted tabular-nums">
                              Utilizado hoy:{' '}
                              <strong className="text-petrol">
                                {s.consumedToday}
                              </strong>{' '}
                              / Cupo:{' '}
                              <strong className="text-petrol">
                                {s.dailyRechargeLimit}
                              </strong>{' '}
                              · Queda:{' '}
                              <strong className="text-forest">
                                {s.remainingToday}
                              </strong>
                            </div>
                            <div className="flex items-center gap-2">
                              <Input
                                type="text"
                                inputMode="numeric"
                                value={editingLimitMap[s.id] ?? ''}
                                onChange={(e) =>
                                  setEditingLimitMap({
                                    ...editingLimitMap,
                                    [s.id]: e.target.value,
                                  })
                                }
                                className="h-11 w-28 text-xs font-extrabold tabular-nums"
                                aria-label={`Cupo diario para ${s.displayName}`}
                              />
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => handleSaveModeratorLimit(s.id)}
                              >
                                Guardar cupo
                              </Button>
                            </div>
                          </div>
                        )}
                      </article>
                    ))}

                    <Pagination
                      currentPage={adminStaffPage}
                      totalItems={staffList.length}
                      pageSize={STAFF_PAGE_SIZE}
                      onPageChange={setAdminStaffPage}
                      itemName="operadores"
                      className="mt-2"
                    />
                  </div>
                )}
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
