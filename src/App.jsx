
import { useState, useEffect, useRef } from 'react';
import { Chess } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import './App.css';

function App() {
  const [game, setGame] = useState(new Chess());
  const [pgnInput, setPgnInput] = useState('');
  const [moveHistory, setMoveHistory] = useState([]);
  const [currentMove, setCurrentMove] = useState(-1);
  const [boardOrientation, setBoardOrientation] = useState('white');

  const engineRef = useRef(null);
  const analysisTurnRef = useRef('w');

  const [engineStatus, setEngineStatus] = useState('Loading...');
  const [evaluation, setEvaluation] = useState(null);
  const [bestMove, setBestMove] = useState('');
  const [engineLines, setEngineLines] = useState([]);
  const [wdl, setWdl] = useState(null);

  const isCheckmate = game.isCheckmate();
  const isDraw = game.isDraw();

  // 1. Initialize Stockfish
  useEffect(() => {
    const worker = new Worker('/stockfish-19-lite-single.js');
    engineRef.current = worker;

    worker.onmessage = (event) => {
      const message =
        typeof event.data === 'string' ? event.data : '';

      if (message.trim() === 'uciok') {
        worker.postMessage('setoption name MultiPV value 3');
        worker.postMessage('setoption name UCI_ShowWDL value true');
        worker.postMessage('isready');
      }

      if (message.trim() === 'readyok') {
        setEngineStatus('Ready');
      }

      if (message.startsWith('info ') && message.includes(' pv ')) {
        const parts = message.trim().split(/\s+/);

        const multipvIndex = parts.indexOf('multipv');
        const pvIndex = parts.indexOf('pv');
        const scoreIndex = parts.indexOf('score');
        const depthIndex = parts.indexOf('depth');
        const wdlIndex = parts.indexOf('wdl');

        const lineNumber =
          multipvIndex !== -1
            ? parseInt(parts[multipvIndex + 1])
            : 1;

        if (pvIndex === -1 || scoreIndex === -1) return;

        const move = parts[pvIndex + 1];
        const scoreType = parts[scoreIndex + 1];
        const rawScore = parseInt(parts[scoreIndex + 2]);

        const depth =
          depthIndex !== -1
            ? parseInt(parts[depthIndex + 1])
            : 0;

        const score =
          scoreType === 'mate'
            ? rawScore > 0 ? 9999 : -9999
            : rawScore;

        const whiteScore =
          analysisTurnRef.current === 'w'
            ? score
            : -score;

        setEngineLines((previous) => {
          const updated = [...previous];

          updated[lineNumber - 1] = {
            move,
            score: whiteScore,
            depth
          };

          return updated;
        });

        if (lineNumber === 1) {
          setEvaluation(whiteScore);

          if (wdlIndex !== -1) {
            const win = parseInt(parts[wdlIndex + 1]);
            const draw = parseInt(parts[wdlIndex + 2]);
            const loss = parseInt(parts[wdlIndex + 3]);

            if (
              Number.isFinite(win) &&
              Number.isFinite(draw) &&
              Number.isFinite(loss)
            ) {
              setWdl({ win, draw, loss });
            }
          }
        }
      }

      if (message.startsWith('bestmove')) {
        const move = message.split(/\s+/)[1];

        if (move && move !== '(none)') {
          setBestMove(move);
        }
      }
    };

    worker.onerror = (error) => {
      console.error('Stockfish worker error:', error);
      setEngineStatus('Engine error');
    };

    worker.postMessage('uci');

    return () => {
      worker.terminate();
      engineRef.current = null;
    };
  }, []);

  // 2. Analyze current position
  useEffect(() => {
    if (!engineRef.current || engineStatus !== 'Ready') {
      return;
    }

    engineRef.current.postMessage('stop');

    setEngineLines([]);
    setEvaluation(null);
    setBestMove('');
    setWdl(null);

    if (moveHistory.length === 0 || game.isGameOver()) {
      return;
    }

    analysisTurnRef.current = game.turn();

    engineRef.current.postMessage(`position fen ${game.fen()}`);
    engineRef.current.postMessage('go depth 12');
  }, [game, engineStatus, moveHistory]);

  // 3. Load PGN
  const handleLoadPgn = () => {
    try {
      const tempGame = new Chess();
      tempGame.loadPgn(pgnInput);

      const history = tempGame.history({ verbose: true });

      if (history.length === 0) {
        alert('The PGN contains no moves.');
        return;
      }

      setMoveHistory(history);
      setCurrentMove(history.length - 1);
      setGame(tempGame);
      setPgnInput('');

      if (engineRef.current) {
        engineRef.current.postMessage('ucinewgame');
      }
    } catch (error) {
      alert('Invalid PGN! Please check the text.');
    }
  };

  // 4. Move navigation
  const goToMove = (index) => {
    const tempGame = new Chess();

    for (let i = 0; i <= index; i++) {
      if (i < moveHistory.length) {
        tempGame.move(moveHistory[i].san);
      }
    }

    setGame(tempGame);
    setCurrentMove(index);
  };

  const nextMove = () => {
    if (currentMove < moveHistory.length - 1) {
      goToMove(currentMove + 1);
    }
  };

  const prevMove = () => {
    if (currentMove > -1) {
      goToMove(currentMove - 1);
    }
  };

  const flipBoard = () => {
    setBoardOrientation((previous) =>
      previous === 'white' ? 'black' : 'white'
    );
  };

  // 5. Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (event.key === 'ArrowRight') nextMove();
      if (event.key === 'ArrowLeft') prevMove();
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [currentMove, moveHistory]);

  // 6. Win-rate calculation
  let whiteWinPercent = 50;

  if (wdl) {
    const total = wdl.win + wdl.draw + wdl.loss;

    if (total > 0) {
      const whiteExpectedScore =
        analysisTurnRef.current === 'w'
          ? (wdl.win + wdl.draw / 2) / total
          : (wdl.loss + wdl.draw / 2) / total;

      whiteWinPercent = whiteExpectedScore * 100;
    }
  } else if (evaluation !== null) {
    whiteWinPercent =
      100 / (1 + Math.pow(10, -evaluation / 400));
  }

  // Keep the bar within 0–100%
  whiteWinPercent = Math.max(0, Math.min(100, whiteWinPercent));

  // 7. Candidate move arrows
  const arrowColors = [
    'rgba(22, 163, 74, 1)',
    'rgba(22, 163, 74, 0.55)',
    'rgba(22, 163, 74, 0.25)'
  ];

  const arrows = engineLines
    .filter((line) => line && line.move && line.move.length >= 4)
    .slice(0, 3)
    .map((line, index) => ({
      startSquare: line.move.slice(0, 2),
      endSquare: line.move.slice(2, 4),
      color: arrowColors[index]
    }));

  // 8. Upload screen
  if (moveHistory.length === 0) {
    return (
      <div className="app">
        <header className="navbar">
          <h1>♟ hehechess</h1>

          <span className="engine-status">
            Engine: {engineStatus}
          </span>
        </header>

        <div className="upload-screen">
          <h2>Import your game</h2>

          <p className="upload-description">
            Paste your PGN below to start analyzing.
          </p>

          <textarea
            rows="8"
            placeholder="1. e4 e5 2. Nf3 Nc6 3. Bb5 a6..."
            value={pgnInput}
            onChange={(event) => setPgnInput(event.target.value)}
          />

          <button className="analyze-button" onClick={handleLoadPgn}>
            Analyze Game →
          </button>
        </div>
      </div>
    );
  }

  // 9. Analyzer screen
  return (
    <div className="app">
      <header className="navbar">
        <h1>♟ hehechess</h1>

        <button
          className="new-game-button"
          onClick={() => {
            setMoveHistory([]);
            setGame(new Chess());
            setCurrentMove(-1);
            setEngineLines([]);
            setEvaluation(null);
            setBestMove('');
            setWdl(null);
          }}
        >
          New Game
        </button>
      </header>

      <main className="analyzer-container">

        {/* BOARD AND VERTICAL WIN-RATE BAR */}
        <div className="board-section">

          <div className="board-with-evaluation">

            <div className="win-rate-container vertical">
              <div
                className="win-rate-white"
                style={{ height: `${whiteWinPercent}%` }}
              />

              <div
                className="win-rate-black"
                style={{ height: `${100 - whiteWinPercent}%` }}
              />
            </div>

            <div className="board-area">
              <div className="board-wrapper">
                <Chessboard
                  options={{
                    position: game.fen(),
                    boardOrientation: boardOrientation,
                    allowDragging: false,
                    arrows: arrows
                  }}
                />
              </div>
            </div>

          </div>

          {/* CONTROLS BELOW THE BOARD */}
          <div className="controls">
            <button onClick={flipBoard}>
              🔄 Flip Board
            </button>

            <button
              onClick={prevMove}
              disabled={currentMove === -1}
            >
              ← Previous
            </button>

            <button
              onClick={nextMove}
              disabled={currentMove === moveHistory.length - 1}
            >
              Next →
            </button>
          </div>

        </div>

        {/* ENGINE AND MOVE LIST */}
        <div className="sidebar-section">

          <div className="engine-panel">
            <h3>Stockfish Analysis (Depth 12)</h3>

            {isCheckmate && (
              <div className="checkmate-message">
                ♛ CHECKMATE!

                <div>
                  {game.turn() === 'w' ? 'Black wins!' : 'White wins!'}
                </div>
              </div>
            )}

            {!isCheckmate && isDraw && (
              <div className="draw-message">
                DRAW
              </div>
            )}

            <p className="engine-info">
              Eval:{' '}
              <strong>
                {game.isGameOver()
                  ? 'Game Over'
                  : evaluation !== null
                    ? evaluation > 0
                      ? `+${(evaluation / 100).toFixed(2)}`
                      : (evaluation / 100).toFixed(2)
                    : 'Calculating...'}
              </strong>
            </p>

            <p className="engine-info">
              Best Move:{' '}
              <strong className="engine-line">
                {game.isGameOver()
                  ? 'No moves available'
                  : bestMove || engineLines[0]?.move || '...'}
              </strong>
            </p>

            <div className="candidate-section">
              <h3>Top 3 Candidate Moves</h3>

              {engineLines.filter(Boolean).map((line, index) => (
                <p key={index} className="candidate-move">
                  <span style={{ color: arrowColors[index] }}>●</span>{' '}
                  {index + 1}. {line.move} —{' '}
                  {line.score > 0 ? '+' : ''}
                  {(line.score / 100).toFixed(2)}
                </p>
              ))}
            </div>
          </div>

          <h3 className="move-list-heading">
            MOVE LIST
          </h3>

          <div className="move-list">
            {moveHistory.map((move, index) => (
              <div key={index} className="move-row">
                <span className="move-number">
                  {index % 2 === 0
                    ? `${Math.floor(index / 2) + 1}.`
                    : '...'}
                </span>

                <span
                  className={`move-san ${
                    currentMove === index ? 'active' : ''
                  }`}
                  onClick={() => goToMove(index)}
                >
                  {move.san}
                </span>
              </div>
            ))}
          </div>

        </div>
      </main>
    </div>
  );
}

export default App;
