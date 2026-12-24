import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Speech from 'expo-speech';
import { Stack, useLocalSearchParams } from 'expo-router';
import type { EnglishWord } from '@syq/shared';
import { api } from '../../lib/api';
import {
  buildTiles,
  dealScreen,
  resultMessage,
  shuffle,
  summarizeResults,
  type MatchTile,
} from '../../lib/word-match';
import { useStudentStore } from '../../store/student';

type Phase = 'setup' | 'loading' | 'playing' | 'done';

const ANIM_MS = 600;
const HIGHLIGHT_MS = 200;
const GAME_SECONDS = 60;
const WORDS_PER_SCREEN = 8;
const NATIVE = Platform.OS !== 'web';

function formatTime(total: number): string {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function WordMatch() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const reviewMode = mode === 'review';
  const student = useStudentStore((s) => s.student);

  const [phase, setPhase] = useState<Phase>('setup');
  const [tiles, setTiles] = useState<MatchTile[]>([]);
  const [matchedIds, setMatchedIds] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<MatchTile | null>(null);
  const [shaking, setShaking] = useState<readonly string[]>([]);
  // The pair currently being resolved; kept highlighted so the second tap gets the same feedback as the first.
  const [pairIds, setPairIds] = useState<readonly string[]>([]);
  const [score, setScore] = useState(0);
  const [success, setSuccess] = useState(0);
  const [fail, setFail] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [speechOn, setSpeechOn] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Round bookkeeping lives in refs so delayed callbacks and the unmount flush see current values.
  const phaseRef = useRef<Phase>('setup');
  const lockedRef = useRef(false);
  const missedRef = useRef(new Map<string, string>());
  const matchedWordsRef = useRef(new Set<string>());
  const matchedCountRef = useRef(0);
  const submittedRef = useRef(true);
  // Words are dealt from a shuffled deck so none repeats until the whole pool has been used.
  const poolRef = useRef<EnglishWord[]>([]);
  const deckRef = useRef<EnglishWord[]>([]);

  const setPhaseBoth = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  const flush = useCallback(() => {
    if (submittedRef.current || !student) return;
    submittedRef.current = true;
    const results = summarizeResults(missedRef.current, matchedWordsRef.current);
    if (results.length === 0) return;
    api.submitEnglishResults(student.id, results).catch((e: unknown) => {
      setSaveError(e instanceof Error ? e.message : String(e));
    });
  }, [student]);

  const finish = useCallback(() => {
    if (phaseRef.current !== 'playing') return;
    setPhaseBoth('done');
    flush();
  }, [flush]);

  // Leaving mid-round must still record what the child already got right/wrong.
  useEffect(() => () => flush(), [flush]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const id = setInterval(() => setRemaining((r) => Math.max(0, r - 1)), 1000);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (phase === 'playing' && remaining <= 0) finish();
  }, [phase, remaining, finish]);

  const dealNextScreen = () => {
    const { screen, deck } = dealScreen(poolRef.current, deckRef.current, WORDS_PER_SCREEN);
    deckRef.current = deck;
    matchedCountRef.current = 0;
    lockedRef.current = false;
    setTiles(buildTiles(screen));
    setMatchedIds(new Set());
    setSelected(null);
    setShaking([]);
    setPairIds([]);
  };

  const beginGame = () => {
    missedRef.current = new Map();
    matchedWordsRef.current = new Set();
    deckRef.current = shuffle(poolRef.current);
    submittedRef.current = false;
    setSaveError(null);
    setScore(0);
    setSuccess(0);
    setFail(0);
    setRemaining(GAME_SECONDS);
    dealNextScreen();
    setPhaseBoth('playing');
  };

  const start = async () => {
    if (!student) return;
    setMessage(null);
    setPhaseBoth('loading');
    try {
      const loaded = reviewMode
        ? await api.englishWords(student.id, 'review', 50)
        : await api.englishWordLibrary();
      if (loaded.length === 0) {
        setMessage(reviewMode ? '暂时没有错词，太棒了！' : '单词库是空的，先去添加单词吧');
        setPhaseBoth('setup');
        return;
      }
      poolRef.current = loaded;
      beginGame();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
      setPhaseBoth('setup');
    }
  };

  const onTilePress = (tile: MatchTile) => {
    if (phaseRef.current !== 'playing' || lockedRef.current || matchedIds.has(tile.id)) return;
    if (tile.lang === 'en' && speechOn) Speech.speak(tile.text, { language: 'en-US' });

    if (!selected) {
      setSelected(tile);
      return;
    }
    if (selected.id === tile.id) {
      setSelected(null);
      return;
    }

    lockedRef.current = true;
    const pair = [selected, tile];
    if (selected.wordId === tile.wordId) {
      matchedWordsRef.current.add(tile.wordId);
      matchedCountRef.current += 2;
      const pairIdList = [selected.id, tile.id];
      setScore((s) => s + 1);
      setSuccess((n) => n + 1);
      setPairIds(pairIdList);
      setSelected(null);
      // Let the second tile light up before both start vanishing, so it reads as "tapped".
      setTimeout(() => {
        if (phaseRef.current !== 'playing') return;
        setMatchedIds((prev) => new Set([...prev, ...pairIdList]));
        setPairIds([]);
        setTimeout(() => {
          if (phaseRef.current !== 'playing') return;
          if (matchedCountRef.current >= tiles.length) dealNextScreen();
          else lockedRef.current = false;
        }, ANIM_MS);
      }, HIGHLIGHT_MS);
      return;
    }

    // Two tiles of the same language are a fumble, not a wrong meaning, so only en↔cn is recorded.
    const en = pair.find((t) => t.lang === 'en');
    const cn = pair.find((t) => t.lang === 'cn');
    if (en && cn) missedRef.current.set(en.wordId, cn.text);
    setScore((s) => Math.max(0, s - 1));
    setFail((n) => n + 1);
    setShaking(pair.map((t) => t.id));
    setPairIds(pair.map((t) => t.id));
    setTimeout(() => {
      setShaking([]);
      setPairIds([]);
      setSelected(null);
      lockedRef.current = false;
    }, ANIM_MS);
  };

  const playing = phase === 'playing';

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Stack.Screen options={{ title: reviewMode ? '错词复习' : '单词消消乐' }} />

      {phase === 'setup' || phase === 'loading' ? (
        <View style={styles.panel}>
          <Text style={styles.label}>限时 1 分钟，看看能完成多少个单词！</Text>
          <GameButton label="开始游戏" onPress={() => void start()} disabled={phase === 'loading'} />
          {phase === 'loading' ? <ActivityIndicator /> : null}
          {message ? <Text style={styles.message}>{message}</Text> : null}
        </View>
      ) : (
        <>
          <View style={styles.status}>
            <Text style={styles.statusText}>倒计时 {playing ? formatTime(remaining) : '--:--'}</Text>
            <Text style={styles.statusText}>⭐ 得分 {score}</Text>
            <Text style={styles.statusText}>已完成 {success} 词</Text>
            <Text style={styles.statusText}>失败 {fail}</Text>
          </View>

          <View style={styles.board}>
            {tiles.map((t) => (
              <TileView
                key={t.id}
                tile={t}
                selected={selected?.id === t.id || pairIds.includes(t.id)}
                matched={matchedIds.has(t.id)}
                shaking={shaking.includes(t.id)}
                onPress={() => onTilePress(t)}
              />
            ))}
          </View>

          <View style={styles.actions}>
            <GameButton label="结束" onPress={finish} disabled={!playing} />
            <GameButton
              label="打乱"
              onPress={() => setTiles((prev) => shuffle(prev))}
              disabled={!playing}
            />
            <GameButton
              label={speechOn ? '🗣️ 朗读开' : '🤐 朗读关'}
              onPress={() => setSpeechOn((v) => !v)}
            />
          </View>
        </>
      )}

      <Modal visible={phase === 'done'} transparent animationType="fade">
        <View style={styles.backdrop}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>游戏结束!</Text>
            <Text style={styles.modalLine}>完成单词：{success} 个</Text>
            <Text style={styles.modalLine}>配对错误：{fail} 次</Text>
            <Text style={styles.modalLine}>最终得分：{score}</Text>
            <Text style={styles.modalMessage}>{resultMessage(success)}</Text>
            {saveError ? <Text style={styles.saveError}>成绩没能保存：{saveError}</Text> : null}
            <GameButton label="再玩一次" onPress={beginGame} />
            <GameButton label="返回" onPress={() => setPhaseBoth('setup')} />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function GameButton({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      style={[styles.button, disabled && styles.buttonDisabled]}
      disabled={disabled}
      onPress={onPress}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

function TileView({
  tile,
  selected,
  matched,
  shaking,
  onPress,
}: {
  tile: MatchTile;
  selected: boolean;
  matched: boolean;
  shaking: boolean;
  onPress: () => void;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const shakeX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!matched) {
      scale.setValue(1);
      opacity.setValue(1);
      return;
    }
    Animated.parallel([
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.2, duration: ANIM_MS * 0.3, useNativeDriver: NATIVE }),
        Animated.timing(scale, { toValue: 0, duration: ANIM_MS * 0.7, useNativeDriver: NATIVE }),
      ]),
      Animated.timing(opacity, { toValue: 0, duration: ANIM_MS, useNativeDriver: NATIVE }),
    ]).start();
  }, [matched, scale, opacity]);

  useEffect(() => {
    if (!shaking) return;
    Animated.sequence(
      [-8, 8, -6, 6, 0].map((toValue) =>
        Animated.timing(shakeX, { toValue, duration: ANIM_MS / 5, useNativeDriver: NATIVE }),
      ),
    ).start();
  }, [shaking, shakeX]);

  const wide = tile.lang === 'en' && tile.text.length > 10;

  return (
    <Animated.View
      pointerEvents={matched ? 'none' : 'auto'}
      style={{ opacity, transform: [{ translateX: shakeX }, { scale }] }}
    >
      <Pressable
        onPress={onPress}
        style={[
          styles.tile,
          wide && styles.tileWide,
          tile.lang === 'en' ? styles.tileEn : styles.tileCn,
          selected && !shaking && styles.tileSelected,
          shaking && styles.tileWrong,
        ]}
      >
        <Text style={[styles.tileText, selected && !shaking && styles.tileTextSelected]}>{tile.text}</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 24, gap: 16, backgroundColor: '#7048e8', alignItems: 'center' },
  panel: {
    width: '100%',
    maxWidth: 500,
    padding: 20,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.15)',
    alignItems: 'center',
    gap: 14,
  },
  label: { color: '#fff', fontSize: 18, fontWeight: '700' },
  message: { color: '#fff', fontSize: 16 },
  status: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    gap: 10,
    width: '100%',
    maxWidth: 500,
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: 25,
    backgroundColor: 'rgba(0,0,0,0.15)',
  },
  statusText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  board: {
    width: '100%',
    maxWidth: 900,
    minHeight: 180,
    padding: 15,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.15)',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 14,
  },
  tile: {
    width: 140,
    height: 90,
    borderRadius: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileWide: { width: 294 },
  tileEn: { backgroundColor: '#ffcc80' },
  tileCn: { backgroundColor: '#81d4fa' },
  tileSelected: { backgroundColor: '#ffa000', borderWidth: 3, borderColor: '#ffeb3b' },
  tileWrong: { borderWidth: 3, borderColor: '#e53935' },
  tileText: { fontSize: 20, fontWeight: '700', color: '#333', textAlign: 'center' },
  tileTextSelected: { color: '#fff' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12 },
  button: {
    minHeight: 44,
    paddingHorizontal: 24,
    justifyContent: 'center',
    borderRadius: 30,
    backgroundColor: '#8bc34a',
  },
  buttonDisabled: { backgroundColor: '#aaa' },
  buttonText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modal: {
    width: '85%',
    maxWidth: 400,
    padding: 28,
    borderRadius: 15,
    backgroundColor: '#fefefe',
    alignItems: 'center',
    gap: 10,
  },
  modalTitle: { fontSize: 28, fontWeight: '700', color: '#7048e8' },
  modalLine: { fontSize: 18, color: '#333' },
  modalMessage: { fontSize: 20, fontWeight: '700', color: '#e91e63', marginVertical: 8 },
  saveError: { color: '#dc2626', fontSize: 14, textAlign: 'center' },
});
