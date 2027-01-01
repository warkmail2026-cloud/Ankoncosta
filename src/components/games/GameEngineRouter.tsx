import React from 'react';
import { GameId } from '../../types';
import { GameComponentProps } from './gameProps';
import { CarromGame } from './CarromGame';
import { Pool8BallGame } from './Pool8BallGame';
import { UnoCardGame } from './UnoCardGame';
import { LudoGame } from './LudoGame';
import { ChessGame } from './ChessGame';
import { CheckersGame } from './CheckersGame';
import { AirHockeyGame } from './AirHockeyGame';
import { BowlingGame } from './BowlingGame';
import { BasketballGame } from './BasketballGame';
import { CarRacingGame } from './CarRacingGame';
import { SnakeGame } from './SnakeGame';
import { TicTacToeGame } from './TicTacToeGame';
import { ConnectFourGame } from './ConnectFourGame';
import { SudokuGame } from './SudokuGame';
import { WordSearchGame } from './WordSearchGame';
import { MemoryMatchGame } from './MemoryMatchGame';
import { MinesweeperGame } from './MinesweeperGame';
import { FruitSliceGame } from './FruitSliceGame';
import { HangmanGame } from './HangmanGame';
import { RpsGame } from './RpsGame';
import { Game2048 } from './Game2048';
import { FlappyArcadeGame } from './FlappyArcadeGame';

export const GameEngineRouter: React.FC<GameComponentProps & { gameId: GameId }> = ({
  gameId,
  ...props
}) => {
  switch (gameId) {
    case 'carrom':
      return <CarromGame {...props} />;
    case 'pool8ball':
      return <Pool8BallGame {...props} />;
    case 'uno':
      return <UnoCardGame {...props} />;
    case 'ludo':
      return <LudoGame {...props} />;
    case 'chess':
      return <ChessGame {...props} />;
    case 'checkers':
      return <CheckersGame {...props} />;
    case 'air_hockey':
      return <AirHockeyGame {...props} />;
    case 'bowling':
      return <BowlingGame {...props} />;
    case 'basketball':
      return <BasketballGame {...props} />;
    case 'car_racing':
      return <CarRacingGame {...props} />;
    case 'snake':
      return <SnakeGame {...props} />;
    case 'tic_tac_toe':
      return <TicTacToeGame {...props} />;
    case 'connect_four':
      return <ConnectFourGame {...props} />;
    case 'sudoku':
      return <SudokuGame {...props} />;
    case 'word_search':
      return <WordSearchGame {...props} />;
    case 'memory_match':
      return <MemoryMatchGame {...props} />;
    case 'minesweeper':
      return <MinesweeperGame {...props} />;
    case 'fruit_slicing':
      return <FruitSliceGame {...props} />;
    case 'hangman':
      return <HangmanGame {...props} />;
    case 'rock_paper_scissors':
      return <RpsGame {...props} />;
    case 'game_2048':
      return <Game2048 {...props} />;
    case 'nexus_sky_flap':
      return <FlappyArcadeGame {...props} />;
  }
};
