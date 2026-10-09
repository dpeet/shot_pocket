// One checklist row as SwiftUI primitives (D7), with G1 tap, G2 leading and G3 trailing swipe actions.
// Every row carries deleteDisabled and Waiting rows moveDisabled, because @expo/ui's List.ForEach attaches
// .onDelete/.onMove unconditionally (S3).
import { Button, Circle, HStack, Image, Spacer, SwipeActions, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityIdentifier,
  accessibilityLabel,
  contentShape,
  deleteDisabled,
  font,
  foregroundStyle,
  frame,
  id,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparatorTint,
  moveDisabled,
  onTapGesture,
  shapes,
  strikethrough,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import type { ReactElement } from 'react';
import type { ItemView } from '../../domain/eventDoc';
import { ROW_MIN_HEIGHT, useTheme, type Tokens } from '../../ui/theme';
import { WHO_DISC_SIZE, whoDiscLook } from '../../ui/WhoDisc';
import { displayId, rowAccessibilityLabel, rowActions, type RowAction } from './checklistActions';

const ROW_INSET_V = 10;

export type ItemRowHandlers = {
  onTap(item: ItemView): void;
  onLater(item: ItemView): void;
  onRestore(item: ItemView): void;
  onEdit(item: ItemView): void;
  onDelete(item: ItemView): void;
  onMoveStep(item: ItemView, dir: 'up' | 'down'): void;
};

const RING = 30;
const WHO = WHO_DISC_SIZE;

/** A ring is a coloured disc with a row-coloured disc on top, because that needs only foregroundStyle and frame. */
function Ring(props: { size: number; width: number; color: string; fill: string }): ReactElement {
  const inner = props.size - props.width * 2;
  return (
    <ZStack modifiers={[frame({ width: props.size, height: props.size })]}>
      <Circle modifiers={[foregroundStyle(props.color), frame({ width: props.size, height: props.size })]} />
      <Circle modifiers={[foregroundStyle(props.fill), frame({ width: inner, height: inner })]} />
    </ZStack>
  );
}

function StatusMark({ item, t }: { item: ItemView; t: Tokens }): ReactElement {
  if (item.status === 'done') {
    return (
      <ZStack modifiers={[frame({ width: RING, height: RING })]}>
        <Circle modifiers={[foregroundStyle(t.accent), frame({ width: RING, height: RING })]} />
        <Image systemName="checkmark" size={15} color={t.accentInk} />
      </ZStack>
    );
  }
  if (item.status === 'later') {
    return (
      <ZStack modifiers={[frame({ width: RING, height: RING })]}>
        <Ring size={RING} width={2} color={t.later} fill={t.bg} />
        <Image systemName="clock" size={15} color={t.later} />
      </ZStack>
    );
  }
  return <Ring size={RING} width={2} color={t.ringIdle} fill={t.bg} />;
}

/**
 * A10: this phone is a hollow ring with a muted letter; the other phone is a filled disc with a bright letter.
 * D23b: no disc at all while the checker is unnamed, because an empty ring reads as a bug and a guessed letter would mislead
 * (the row's accessibility label already says which phone checked it).
 */
function WhoDisc({ item, t }: { item: ItemView; t: Tokens }): ReactElement | null {
  if (item.status === 'open' || item.statusInitial === null) return null;
  const letter = item.statusInitial;
  const textModifiers = [font({ textStyle: 'caption2', weight: 'bold' })];
  const frameModifiers = [frame({ width: WHO, height: WHO })];
  const look = whoDiscLook(t, item.statusBySelf);
  if (look.ring) {
    return (
      <ZStack modifiers={frameModifiers}>
        <Ring size={WHO} width={1} color={look.borderColor ?? t.ringIdle} fill={look.backgroundColor} />
        <Text modifiers={[...textModifiers, foregroundStyle(look.letterColor)]}>{letter}</Text>
      </ZStack>
    );
  }
  return (
    <ZStack modifiers={frameModifiers}>
      <Circle modifiers={[foregroundStyle(look.backgroundColor), frame({ width: WHO, height: WHO })]} />
      <Text modifiers={[...textModifiers, foregroundStyle(look.letterColor)]}>{letter}</Text>
    </ZStack>
  );
}

export function ItemRow(props: {
  item: ItemView;
  section: 'active' | 'waiting';
  screenReader: boolean;
  handlers: ItemRowHandlers;
}): ReactElement {
  const { item, section, screenReader, handlers } = props;
  const { t, scheme } = useTheme();
  // Canvas Edit grey is `line` on dark; on light, `line` is near-white behind a white glyph, so it takes the muted ink.
  const editTint = scheme === 'dark' ? t.line : t.textMuted;
  const done = item.status === 'done';
  const shortId = displayId(item);
  const actions = rowActions(item, section, screenReader);

  const button = (action: RowAction): ReactElement => {
    switch (action) {
      case 'later':
        return <Button key={action} label="Later" systemImage="clock" onPress={() => handlers.onLater(item)} modifiers={[tint(t.later)]} />;
      case 'restore':
        return (
          <Button key={action} label="Restore" systemImage="arrow.uturn.backward" onPress={() => handlers.onRestore(item)} modifiers={[tint(t.later)]} />
        );
      case 'edit':
        return <Button key={action} label="Edit" systemImage="pencil" onPress={() => handlers.onEdit(item)} modifiers={[tint(editTint)]} />;
      case 'delete':
        return (
          <Button key={action} label="Delete" systemImage="trash" role="destructive" onPress={() => handlers.onDelete(item)} modifiers={[tint(t.danger)]} />
        );
      case 'moveUp':
        return <Button key={action} label="Move up" systemImage="arrow.up" onPress={() => handlers.onMoveStep(item, 'up')} modifiers={[tint(t.fill)]} />;
      case 'moveDown':
        return (
          <Button key={action} label="Move down" systemImage="arrow.down" onPress={() => handlers.onMoveStep(item, 'down')} modifiers={[tint(t.fill)]} />
        );
    }
  };

  // A user item has no display id (D9), so its label is a plain string; a seed item nests the muted id before it.
  const labelContent =
    shortId === null ? (
      item.label
    ) : (
      [
        <Text key="id" modifiers={[font({ textStyle: 'body', weight: 'medium' }), foregroundStyle(t.textMuted)]}>{`${shortId}  `}</Text>,
        <Text key="label">{item.label}</Text>,
      ]
    );

  return (
    <SwipeActions>
      <HStack
        spacing={14}
        alignment="center"
        modifiers={[
          // The 10 pt insets count toward the 64 pt row (canvas: min-height 64 with 10 pt padding), because a 64 pt frame
          // plus insets rendered 84 pt rows in the C3 simulator run and showed two fewer rows than the canvas.
          frame({ minHeight: ROW_MIN_HEIGHT - 2 * ROW_INSET_V, alignment: 'leading' }),
          listRowInsets({ top: ROW_INSET_V, leading: 20, bottom: ROW_INSET_V, trailing: 16 }),
          contentShape(shapes.rectangle()),
          onTapGesture(() => handlers.onTap(item)),
          accessibilityElement('combine'),
          accessibilityAddTraits(['isButton']),
          accessibilityLabel(rowAccessibilityLabel(item, section)),
          accessibilityIdentifier(`row-${item.id}`),
          deleteDisabled(true),
          moveDisabled(section === 'waiting'),
          listRowBackground(t.bg),
          listRowSeparatorTint(t.hairline),
          id(item.id),
        ]}>
        <StatusMark item={item} t={t} />
        <VStack alignment="leading" spacing={2}>
          <Text
            modifiers={[
              font({ textStyle: 'body', weight: 'semibold' }),
              foregroundStyle(done ? t.textMuted : t.text),
              strikethrough({ isActive: done, pattern: 'solid' }),
              lineLimit(2),
            ]}>
            {labelContent}
          </Text>
          {item.people === null || item.people === '' ? null : (
            <Text modifiers={[font({ textStyle: 'subheadline' }), foregroundStyle(t.textMuted), lineLimit(1)]}>{item.people}</Text>
          )}
        </VStack>
        <Spacer />
        <WhoDisc item={item} t={t} />
      </HStack>
      <SwipeActions.Actions edge="leading" allowsFullSwipe>
        {actions.leading.map(button)}
      </SwipeActions.Actions>
      <SwipeActions.Actions edge="trailing" allowsFullSwipe={false}>
        {actions.trailing.map(button)}
      </SwipeActions.Actions>
    </SwipeActions>
  );
}
