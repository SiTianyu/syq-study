import type { CSSProperties } from 'react';
import { Image, Platform, StyleSheet, Text, View, type ImageStyle, type ViewStyle } from 'react-native';
import type { HomeworkReviewItem } from '@syq/shared';

interface Props {
  imageUri: string;
  items: HomeworkReviewItem[];
}

const webImgStyle: CSSProperties = {
  width: '100%',
  height: '100%',
  objectFit: 'contain',
  display: 'block',
};

export function HomeworkImageOverlay({ imageUri, items }: Props) {
  const withBbox = items.filter((it) => it.bbox);

  return (
    <View style={styles.wrap}>
      {Platform.OS === 'web' ? (
        // eslint-disable-next-line jsx-a11y/alt-text -- decorative homework photo
        <img src={imageUri} style={webImgStyle} />
      ) : (
        <Image source={{ uri: imageUri }} style={styles.nativeImage} resizeMode="contain" />
      )}
      {withBbox.map((it) => {
        const b = it.bbox!;
        const boxStyle: ViewStyle = {
          position: 'absolute',
          left: `${b.x * 100}%`,
          top: `${b.y * 100}%`,
          width: `${b.w * 100}%`,
          height: `${b.h * 100}%`,
        };
        return (
          <View
            key={it.id}
            style={[styles.marker, boxStyle, it.isCorrect ? styles.correct : styles.wrong]}
            pointerEvents="none"
          >
            <Text style={styles.markerText}>{it.isCorrect ? '✓' : '✗'}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    aspectRatio: 3 / 4,
    backgroundColor: '#f3f4f6',
    borderRadius: 12,
    overflow: 'hidden',
  },
  nativeImage: { width: '100%', height: '100%' } satisfies ImageStyle,
  marker: {
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderRadius: 4,
  },
  correct: { borderColor: '#16a34a', backgroundColor: 'rgba(22,163,74,0.15)' },
  wrong: { borderColor: '#dc2626', backgroundColor: 'rgba(220,38,38,0.15)' },
  markerText: { fontSize: 16, fontWeight: '700' },
});
