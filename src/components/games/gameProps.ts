import { GameDifficulty, GameRoomState } from '../../types';

export type PlayMode = 'solo' | 'bot' | 'pass_and_play' | 'online';

export interface GameComponentProps {
  mode: PlayMode;
  difficulty: GameDifficulty;
  roomState?: GameRoomState | null;
  currentUid: string;
  currentName: string;
  peerUid?: string;
  peerName?: string;
  isOnlineHost?: boolean;
  seed?: number;
  onSyncState?: (
    nextBoardState: Record<string, unknown>,
    nextTurnUid?: string
  ) => Promise<void> | void;
  onPatchState?: (
    boardStatePatch: Record<string, unknown>,
    nextTurnUid?: string,
    playerScore?: number
  ) => Promise<void> | void;
  onFinish: (result: {
    outcome: 'win' | 'loss' | 'draw';
    score: number;
    scores?: Record<string, number>;
    winnerUid?: string;
    summary?: string;
  }) => void;
}
