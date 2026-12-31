// デッキメーカーと投稿編集で共通のリーサル計算・候補選択を使用する。
(function () {
  'use strict';

  window.createLethalPlanner = function ({ deck, getCard, normCd5, imgSrcOf, getDeckEntriesSorted }) {
  const FALLBACK_IMG = 'img/cards/00000.webp';
  // =========================
  // リーサルプラン仮組
  // =========================
  const LETHAL_PLANNER_TARGET = 30;
  const LETHAL_PLANNER_MAX_REPEAT_COUNT = 15;
  const LETHAL_PLANNER_DEFAULT_REPEAT_COUNT = 3;
  const lethalPlannerSelections = [];
  const lethalPlannerCardSelections = new Map();
  let lethalPlannerCandidates = new Map();
  let lethalPlannerEventsBound = false;
  let lethalPlannerDragIndex = null;
  let lethalPlannerOrderStepId = null;
  let lethalPlannerReordering = false;
  // 0 は追加、それ以外の正数は変更対象の打点枠。表示時は未設定も追加扱い。
  let lethalPlannerPickerStepId = null;
  let lethalPlannerIgnoreOrderClickUntil = 0;
  let lethalPlannerStepId = 0;
  let lethalAutoPreviewTimer = null;
  let allowedAutoLethalOptions = null;
  let allowedAutoLethalRepeatCounts = new Map();
  let allowedAutoLethalCardCopyLimits = new Map();
  let lethalPlannerAutoFilterActive = false;
  let lethalCandidateTooltip = null;
  let lethalCandidateTooltipTimer = null;
  let lethalCandidateTooltipButton = null;
  let lethalAutoFilterModal = null;
  let lethalAutoFilterLastFocus = null;
  let lethalReportDialog = null;
  const LETHAL_REPORT_FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSd_-3T97rnhaAKVS76-0YDzYM4Lp9T1XdBrH0Hf4ksjB2y_Nw/viewform?usp=header';
  const LETHAL_PLANNER_AUTO_RESULT_LIMIT = 10;
  const LETHAL_PLANNER_AUTO_BEAM_WIDTH = 50;
  const LETHAL_CANDIDATE_TOOLTIP_DELAY = 200;
  const LETHAL_CANDIDATE_TOOLTIP_MAX_CARDS = 5;

  const lethalPlannerTypes = [
    { key: 'attack', label: '攻撃', icon: '⚔' },
    { key: 'burn', label: 'バーン', icon: '🔥' },
    { key: 'buff', label: 'バフ', icon: '💪' },
  ];

  const LETHAL_SOURCE_DEFS = [
    { sourceKind: 'attack', displayType: 'attack', lethalKey: 'attack' },
    { sourceKind: 'freeBurn', displayType: 'burn', lethalKey: 'freeBurn' },
    { sourceKind: 'freeBuff', displayType: 'buff', lethalKey: 'freeBuff' },
    {
      sourceKind: 'lethalBuff',
      displayType: 'buff',
      lethalKey: 'lethalBuff',
      requiresAttack: true,
    },
  ];

  function getLethalPlannerCandidateKey_(type, value) {
    return `${type}:${value}`;
  }

  function getLethalPlannerNumber_(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
  }

  function getLethalPlannerValues_(lethal) {
    if (!lethal) return [];
    const values = (Array.isArray(lethal.values) ? lethal.values : [])
      .map(getLethalPlannerNumber_)
      .filter(value => value !== null)
      .map(value => ({
        value,
        isRepeat: false,
        defaultOff: lethal.defaultOff === true,
      }));
    const repeatValue = getLethalPlannerNumber_(lethal.repeat?.value);
    if (repeatValue !== null && !values.some(item => item.value === repeatValue)) {
      values.push({
        value: repeatValue,
        isRepeat: true,
        defaultOff: lethal.defaultOff === true,
      });
    }
    return values;
  }

  // 構造化前の lethal_burn（数値・カンマ区切り・「*」付き）を補完する
  function getLegacyLethalPlannerBurnValues_(value) {
    return String(value ?? '')
      .split(',')
      .map(item => {
        const normalized = item.trim();
        const burnValue = getLethalPlannerNumber_(normalized.replace('*', ''));
        return burnValue === null
          ? null
          : { value: burnValue, isRepeat: normalized.includes('*') };
      })
      .filter(item => item !== null);
  }

  function buildLethalPlannerCandidates_() {
    const candidates = new Map();
    let deckOrder = 0;

    for (const [cd, rawCount] of Object.entries(deck)) {
      const card = getCard(cd);
      const count = Math.max(0, Number(rawCount) || 0);
      const currentDeckOrder = deckOrder;
      deckOrder += 1;
      if (!card || count === 0) continue;

      for (const sourceDef of LETHAL_SOURCE_DEFS) {
        const lethal = card.lethal?.[sourceDef.lethalKey];
        if (!lethal) continue;

        const normalValues = [...new Set(
          (Array.isArray(lethal.values) ? lethal.values : [])
            .map(getLethalPlannerNumber_)
            .filter(value => value !== null)
        )];
        const minimumNormalValue = normalValues.length > 0 ? Math.min(...normalValues) : null;
        for (const value of normalValues) {
          addLethalPlannerCandidate_(
            candidates,
            sourceDef.displayType,
            value,
            cd,
            card,
            count,
            false,
            {
              sourceKind: sourceDef.sourceKind,
              attackValue: sourceDef.sourceKind === 'attack' ? value : null,
              requiresAttack: sourceDef.requiresAttack === true,
              valuesCount: normalValues.length,
              isMinimumValue: value === minimumNormalValue,
              defaultOff: lethal.defaultOff === true,
              deckOrder: currentDeckOrder,
            }
          );
        }

        const repeatValue = getLethalPlannerNumber_(lethal.repeat?.value);
        if (repeatValue !== null) {
          addLethalPlannerCandidate_(candidates, sourceDef.displayType, repeatValue, cd, card, count, true, {
            sourceKind: sourceDef.sourceKind,
            attackValue: sourceDef.sourceKind === 'attack' ? repeatValue : null,
            requiresAttack: sourceDef.requiresAttack === true,
            valuesCount: 1,
            isMinimumValue: true,
            defaultOff: lethal.defaultOff === true,
            deckOrder: currentDeckOrder,
          });
        }
      }

      const hasStructuredBurn =
        getLethalPlannerValues_(card.lethal?.freeBurn).length > 0 ||
        getLethalPlannerValues_(card.lethal?.lethalBurn).length > 0;
      if (!hasStructuredBurn) {
        for (const legacyBurn of getLegacyLethalPlannerBurnValues_(card.lethal_burn)) {
          addLethalPlannerCandidate_(
            candidates,
            'burn',
            legacyBurn.value,
            cd,
            card,
            count,
            legacyBurn.isRepeat,
            {
              sourceKind: 'freeBurn',
              valuesCount: 1,
              isMinimumValue: true,
              defaultOff: false,
              deckOrder: currentDeckOrder,
            }
          );
        }
      }

      const attackValues = getLethalPlannerValues_(card.lethal?.attack);
      const lethalBurnValues = getLethalPlannerValues_(card.lethal?.lethalBurn);
      for (const attack of attackValues) {
        for (const lethalBurn of lethalBurnValues) {
          addLethalPlannerCandidate_(
            candidates,
            'attack',
            attack.value + lethalBurn.value,
            cd,
            card,
            count,
            attack.isRepeat || lethalBurn.isRepeat,
            {
              sourceKind: 'attack',
              valuesCount: attackValues.length * lethalBurnValues.length,
              isMinimumValue: false,
              deckOrder: currentDeckOrder,
              candidateKey: getLethalPlannerCandidateKey_(
                'attack',
                attack.value + lethalBurn.value
              ),
              display: String(attack.value + lethalBurn.value),
              detailDisplay: `${attack.value}+${lethalBurn.value}`,
              attackValue: attack.value,
              lethalBurnValue: lethalBurn.value,
              defaultOff: attack.defaultOff || lethalBurn.defaultOff,
              forceDeckCount: true,
            }
          );
        }
      }
    }

    return candidates;
  }

  function addLethalPlannerCandidate_(candidates, type, value, cd, card, count, isRepeat, sourceMeta) {
    const key = sourceMeta?.candidateKey || getLethalPlannerCandidateKey_(type, value);
    let candidate = candidates.get(key);
    if (!candidate) {
      candidate = {
        key,
        type,
        value,
        display: sourceMeta?.display || String(value),
        attackValue: sourceMeta?.attackValue ?? null,
        lethalBurnValue: sourceMeta?.lethalBurnValue ?? null,
        repeat: false,
        cards: new Map(),
        sources: new Map(),
      };
      candidates.set(key, candidate);
    }

    const cardKey = normCd5(cd);
    const sourceKind = sourceMeta?.sourceKind || type;
    const sourceKey = sourceMeta?.forceDeckCount
      ? `${cardKey}:attack`
      : isRepeat
      ? `${cardKey}:${sourceKind}:repeat:${value}`
      : `${cardKey}:${sourceKind}`;
    const sourceVariantKey = [
      sourceKey,
      sourceMeta?.attackValue ?? '',
      sourceMeta?.lethalBurnValue ?? '',
      isRepeat ? 'repeat' : 'normal',
    ].join(':');
    if (!candidate.sources.has(sourceVariantKey)) {
      candidate.sources.set(sourceVariantKey, {
        cardId: cardKey,
        cardName: card.name || cardKey,
        sourceKey,
        sourceKind,
        type,
        value,
        display: sourceMeta?.display || String(value),
        detailDisplay: sourceMeta?.detailDisplay || sourceMeta?.display || String(value),
        attackValue: sourceMeta?.attackValue ?? null,
        lethalBurnValue: sourceMeta?.lethalBurnValue ?? null,
        candidateKey: key,
        sourceVariantKey,
        count: isRepeat && !sourceMeta?.forceDeckCount
          ? LETHAL_PLANNER_MAX_REPEAT_COUNT
          : count,
        deckCount: count,
        valuesCount: sourceMeta?.valuesCount || 1,
        isMinimumValue: sourceMeta?.isMinimumValue === true,
        defaultOff: sourceMeta?.defaultOff === true,
        deckOrder: sourceMeta?.deckOrder ?? Number.MAX_SAFE_INTEGER,
        isRepeat,
        requiresAttack: sourceMeta?.requiresAttack === true,
      });
    }
    candidate.repeat ||= isRepeat;

    if (!candidate.cards.has(cardKey)) {
      candidate.cards.set(cardKey, { cd: cardKey, name: card.name || cardKey, count });
    }
  }

  function getLethalPlannerAttackSourceUsedCount_(sourceKey, excludedStepId = null) {
    return lethalPlannerSelections.reduce((total, selection) => {
      if (
        selection.type !== 'attack' ||
        selection.stepId === excludedStepId ||
        selection.sourceKey !== sourceKey
      ) {
        return total;
      }
      return total + 1;
    }, 0);
  }

  function findLethalPlannerAttackAssignment_(lethalBuffSource) {
    return getLethalPlannerAttackAssignments_(lethalBuffSource)[0] || null;
  }

  function getLethalPlannerAttackAssignments_(lethalBuffSource) {
    const assignments = [];
    for (const selection of lethalPlannerSelections) {
      if (selection.type !== 'attack') continue;
      if (selection.lethalBurnValue != null) continue;
      const alreadyLinked = lethalPlannerSelections.some(buffSelection =>
        buffSelection.sourceKind === 'lethalBuff' &&
        buffSelection.linkedAttackStepId === selection.stepId
      );
      if (alreadyLinked) continue;
      if ((selection.locked || selection.pinnedCardId) && selection.cardId !== lethalBuffSource.cardId) continue;

      const candidateSource = selection.candidateSources?.find(source =>
        source.cardId === lethalBuffSource.cardId
      );
      if (!candidateSource) continue;

      const usedCount = getLethalPlannerAttackSourceUsedCount_(
        candidateSource.sourceKey,
        selection.stepId
      );
      if (usedCount >= candidateSource.count) continue;

      assignments.push({ selection, candidateSource });
    }
    return assignments;
  }

  function isLethalPlannerSourceUnlocked_(source) {
    return !source.requiresAttack || Boolean(findLethalPlannerAttackAssignment_(source));
  }

  function removeOrphanedLethalPlannerBuffs_() {
    const attackStepIds = new Set(
      lethalPlannerSelections
        .filter(selection => selection.type === 'attack')
        .map(selection => selection.stepId)
    );
    for (let index = lethalPlannerSelections.length - 1; index >= 0; index -= 1) {
      const selection = lethalPlannerSelections[index];
      if (
        selection.sourceKind === 'lethalBuff' &&
        !attackStepIds.has(selection.linkedAttackStepId)
      ) {
        lethalPlannerSelections.splice(index, 1);
      }
    }
  }

  function unlockLinkedLethalPlannerAttack_(linkedAttackStepId) {
    if (!linkedAttackStepId) return;
    const hasOtherLinkedBuff = lethalPlannerSelections.some(selection =>
      selection.sourceKind === 'lethalBuff' &&
      selection.linkedAttackStepId === linkedAttackStepId
    );
    if (hasOtherLinkedBuff) return;

    const attackSelection = lethalPlannerSelections.find(selection =>
      selection.type === 'attack' && selection.stepId === linkedAttackStepId
    );
    if (attackSelection) attackSelection.locked = false;
  }

  function sortLethalPlannerSources_(sources) {
    return sources.sort((a, b) =>
      Number(a.isRepeat) - Number(b.isRepeat) ||
      a.valuesCount - b.valuesCount ||
      Number(b.isMinimumValue) - Number(a.isMinimumValue) ||
      b.deckCount - a.deckCount ||
      a.deckOrder - b.deckOrder
    );
  }

  function getLethalPlannerStepCardOptions_(step) {
    const candidate = lethalPlannerCandidates.get(step.key);
    if (!candidate?.sources) return [];
    const cards = new Map();
    for (const source of candidate.sources.values()) {
      if (
        step.autoOptionKeys instanceof Set &&
        !step.autoOptionKeys.has(getLethalPlannerAutoOptionKey_(source))
      ) {
        continue;
      }
      if (!source.cardId || (step.pinnedCardId && step.pinnedCardId !== source.cardId)) continue;
      if (!cards.has(source.cardId)) {
        cards.set(source.cardId, {
          cd: source.cardId,
          name: source.cardName || getCard(source.cardId)?.name || source.cardId,
          count: source.deckCount,
          hasPlainAttack: false,
          attackBreakdowns: new Set(),
        });
      }
      const card = cards.get(source.cardId);
      if (source.isRepeat) card.count = Math.max(card.count, source.count);
      if (source.type === 'attack') {
        if (source.lethalBurnValue == null) card.hasPlainAttack = true;
        else card.attackBreakdowns.add(source.detailDisplay);
      }
    }
    return [...cards.values()].map(card => ({
      ...card,
      requiresTrigger: !card.hasPlainAttack && card.attackBreakdowns.size > 0,
      supplement:
        !card.hasPlainAttack && card.attackBreakdowns.size > 0
          ? `(${[...card.attackBreakdowns].join('/')})`
          : '',
    }));
  }

  function canAssignLethalPlannerSteps_(steps, forcedStepId, forcedCardId, onAssignment) {
    const linkedTriggerSteps = steps.filter(step =>
      (step.sourceKind === 'lethalBuff' || step.sourceKind === 'lethalBurn') &&
      step.linkedAttackStepId != null
    );
    const consumingSteps = steps
      .filter(step => !linkedTriggerSteps.includes(step))
      .sort((a, b) =>
        getLethalPlannerStepCardOptions_(a).length - getLethalPlannerStepCardOptions_(b).length
      );
    const forcedLinkedStep = linkedTriggerSteps.find(step => step.stepId === forcedStepId);
    const assignments = new Map();
    const copyUseCounts = new Map();

    const isCompleteAssignmentValid = () => {
      const triggerUseCounts = new Map();
      for (const step of consumingSteps) {
        const assignedCard = assignments.get(step.stepId);
        if (!assignedCard?.requiresTrigger) continue;
        const cardId = assignedCard.cd;
        triggerUseCounts.set(cardId, (triggerUseCounts.get(cardId) || 0) + 1);
      }
      for (const step of linkedTriggerSteps) {
        const cardId = assignments.get(step.linkedAttackStepId)?.cd;
        if (!cardId) return false;
        if (!getLethalPlannerStepCardOptions_(step).some(card => card.cd === cardId)) {
          return false;
        }
        if (forcedLinkedStep === step && cardId !== forcedCardId) return false;
        triggerUseCounts.set(cardId, (triggerUseCounts.get(cardId) || 0) + 1);
      }

      const cardIds = new Set([...copyUseCounts.keys(), ...triggerUseCounts.keys()]);
      for (const cardId of cardIds) {
        const deckCount = Math.max(
          0,
          ...steps.flatMap(step =>
            getLethalPlannerStepCardOptions_(step)
              .filter(card => card.cd === cardId)
              .map(card => card.count)
          )
        );
        const copyUse = copyUseCounts.get(cardId) || 0;
        const triggerUse = triggerUseCounts.get(cardId) || 0;
        if (Math.max(copyUse, triggerUse) > deckCount) return false;
      }
      return true;
    };

    const assignStep = (index) => {
      if (index >= consumingSteps.length) {
        if (!isCompleteAssignmentValid()) return false;
        if (!onAssignment) return true;
        const resolved = new Map([...assignments].map(([id, card]) => [id, card.cd]));
        for (const step of linkedTriggerSteps) {
          resolved.set(step.stepId, resolved.get(step.linkedAttackStepId));
        }
        return onAssignment(resolved);
      }
      const step = consumingSteps[index];
      const forcedCardForStep =
        step.stepId === forcedStepId
          ? forcedCardId
          : forcedLinkedStep?.linkedAttackStepId === step.stepId
            ? forcedCardId
            : null;
      for (const card of getLethalPlannerStepCardOptions_(step)) {
        if (forcedCardForStep && card.cd !== forcedCardForStep) continue;
        const nextCopyUse = (copyUseCounts.get(card.cd) || 0) + 1;
        if (nextCopyUse > card.count) continue;
        assignments.set(step.stepId, card);
        copyUseCounts.set(card.cd, nextCopyUse);
        if (assignStep(index + 1)) return true;
        assignments.delete(step.stepId);
        if (nextCopyUse === 1) copyUseCounts.delete(card.cd);
        else copyUseCounts.set(card.cd, nextCopyUse - 1);
      }
      return false;
    };

    return assignStep(0);
  }

  function resolveSelectedLethalStepCandidates_(steps) {
    const resolved = new Map();
    const consumingSteps = steps.filter(step =>
      !(
        (step.sourceKind === 'lethalBuff' || step.sourceKind === 'lethalBurn') &&
        step.linkedAttackStepId != null
      )
    );

    for (const step of consumingSteps) {
      const possibleCards = getLethalPlannerStepCardOptions_(step).filter(card =>
        canAssignLethalPlannerSteps_(consumingSteps, step.stepId, card.cd)
      );
      resolved.set(step.stepId, {
        stepId: step.stepId,
        label: step.display || String(step.value),
        fixedCards: possibleCards.length === 1 ? possibleCards : [],
        candidateCards: possibleCards.length === 1 ? [] : possibleCards,
      });
    }

    for (const step of steps) {
      if (resolved.has(step.stepId)) continue;
      const linkedCards = getLethalPlannerStepCardOptions_(step).filter(card =>
        canAssignLethalPlannerSteps_(steps, step.stepId, card.cd)
      );
      resolved.set(step.stepId, {
        stepId: step.stepId,
        label: step.display || String(step.value),
        fixedCards: linkedCards.length === 1 ? linkedCards : [],
        candidateCards: linkedCards.length === 1 ? [] : linkedCards,
      });
    }
    return resolved;
  }

  function getAvailableLethalPlannerSource_(
    candidate,
    availableCards = getAvailableCardsForLethalCandidate_(candidate),
    preferredCardId = null
  ) {
    const availableCardIds = new Set(
      availableCards.map(card => card.cd)
    );
    return sortLethalPlannerSources_(
      [...(candidate?.sources.values() || [])].filter(source =>
        availableCardIds.has(source.cardId) &&
        (!preferredCardId || preferredCardId === source.cardId) &&
        isLethalPlannerSourceUnlocked_(source)
      )
    )[0] || null;
  }

  function getLethalPlannerAutoOptionKey_(source) {
    return `${source.cardId}|${source.sourceVariantKey}|${source.candidateKey}`;
  }

  function getLethalPlannerAutoSourceGroups_(enabledOptionKeys, repeatCounts, cardCopyLimits = new Map()) {
    const groups = new Map();
    for (const candidate of lethalPlannerCandidates.values()) {
      for (const source of candidate.sources.values()) {
        if (source.isRepeat && !enabledOptionKeys) continue;
        if (enabledOptionKeys && !enabledOptionKeys.has(getLethalPlannerAutoOptionKey_(source))) {
          continue;
        }
        if (!groups.has(source.sourceKey)) {
          const repeatCount = source.isRepeat
            ? repeatCounts.get(getLethalPlannerAutoOptionKey_(source))
            : null;
          groups.set(source.sourceKey, {
            sourceKey: source.sourceKey,
            sourceKind: source.sourceKind,
            cardId: source.cardId,
            count: Number.isInteger(repeatCount)
              ? Math.min(source.count, Math.max(1, repeatCount))
              : Math.min(source.count, source.isRepeat ? Infinity : (cardCopyLimits.get(source.cardId) ?? source.deckCount)),
            sources: [],
          });
        }
        groups.get(source.sourceKey).sources.push(source);
      }
    }
    return [...groups.values()];
  }

  // 自動計算のON/OFFは生成条件だけに適用し、手動差し替えでは全カードを対象にする。
  function getLethalPlannerAutoReplacementGroups_(repeatCounts, cardCopyLimits) {
    const allOptionKeys = new Set();
    const allRepeatCounts = new Map(repeatCounts);
    for (const candidate of lethalPlannerCandidates.values()) {
      for (const source of candidate.sources.values()) {
        const key = getLethalPlannerAutoOptionKey_(source);
        allOptionKeys.add(key);
        if (source.isRepeat && !allRepeatCounts.has(key)) {
          allRepeatCounts.set(key, Math.min(LETHAL_PLANNER_DEFAULT_REPEAT_COUNT, source.count));
        }
      }
    }
    return getLethalPlannerAutoSourceGroups_(allOptionKeys, allRepeatCounts, cardCopyLimits);
  }

  function getLethalPlannerAutoStateScore_(state) {
    const stepCount = state.items.length;
    const overDamage = Math.max(0, state.total - LETHAL_PLANNER_TARGET);
    const repeatUseCount = state.items.filter(item => item.isRepeat).length;
    const lethalBuffCount = state.items.filter(item => item.sourceKind === 'lethalBuff').length;
    const buffCount = state.items.filter(item => item.type === 'buff').length;
    const estimatedCost = state.items.reduce((total, item) => {
      const cost = Number(getCard(item.cardId)?.cost);
      return total + (Number.isFinite(cost) ? cost : 0);
    }, 0);
    return stepCount * 100
      + overDamage * 20
      + repeatUseCount * 15
      + lethalBuffCount * 10
      + buffCount * 8
      + estimatedCost;
  }

  function getLethalPlannerAutoStateKey_(state) {
    return state.items
      .map(item => `${item.sourceVariantKey}:${item.display || item.value}`)
      .sort()
      .join('|');
  }

  function getLethalAutoFormula_(plan) {
    return plan.items.map(item => ({
      rank: item.type === 'buff' ? 2 : item.sourceKind === 'freeBurn' ? 1 : 0,
      value: item.value,
      label: item.type === 'buff' ? '(+' + item.value + ')'
        : item.sourceKind === 'freeBurn' ? '🔥' + item.value
        : item.lethalBurnValue != null ? '(' + item.detailDisplay + ')' : String(item.value),
    }))
      .sort((a, b) => a.rank - b.rank || a.value - b.value || a.label.localeCompare(b.label))
      .map(item => item.label).join(' + ');
  }

  // 同じ打点式の表示例は、同名カードの重複が少ない組み合わせを優先する。
  // 重複が必要な式や、ユーザーが指定した枚数・差し替え条件は除外しない。
  function getLethalAutoDuplicateNameCount_(plan) {
    const names = new Set(plan.items.map(item => item.cardName || getCard(item.cardId)?.name || item.cardId));
    return plan.items.length - names.size;
  }

  function groupLethalAutoPlans_(plans) {
    const groups = new Map();
    for (const plan of plans) {
      const formula = getLethalAutoFormula_(plan);
      const key = plan.total + '|' + formula;
      const existing = groups.get(key);
      if (existing) {
        if (getLethalAutoDuplicateNameCount_(plan) < getLethalAutoDuplicateNameCount_(existing.plan)) {
          existing.plan = plan;
        }
      } else if (groups.size < LETHAL_PLANNER_AUTO_RESULT_LIMIT) {
        groups.set(key, { formula, total: plan.total, plan });
      }
    }
    return [...groups.values()];
  }

  function deduplicateLethalPlannerAutoPlans_(plans) {
    const representativePlans = new Map();
    for (const plan of plans) {
      // 同じ打点でも、使うカードが違う組み合わせは別候補にする。
      const signature = getLethalPlannerAutoStateKey_(plan);
      const current = representativePlans.get(signature);
      if (!current || getLethalPlannerAutoStateScore_(plan) < getLethalPlannerAutoStateScore_(current)) {
        representativePlans.set(signature, plan);
      }
    }
    return [...representativePlans.values()].sort((a, b) =>
      getLethalPlannerAutoStateScore_(a) - getLethalPlannerAutoStateScore_(b)
      || a.items.length - b.items.length
    );
  }

  function trimLethalPlannerAutoStates_(states) {
    const uniqueStates = new Map();
    for (const state of states) {
      const key = getLethalPlannerAutoStateKey_(state);
      const current = uniqueStates.get(key);
      if (!current || getLethalPlannerAutoStateScore_(state) < getLethalPlannerAutoStateScore_(current)) {
        uniqueStates.set(key, state);
      }
    }
    const sorted = [...uniqueStates.values()].sort((a, b) =>
      getLethalPlannerAutoStateScore_(a) - getLethalPlannerAutoStateScore_(b)
      || a.items.length - b.items.length
    );
    if (sorted.length <= LETHAL_PLANNER_AUTO_BEAM_WIDTH) return sorted;
    // 探索の上限が同じ式のカード違いで埋まらないようにする。
    const leaders = new Map();
    for (const state of sorted) {
      const key = getLethalAutoFormula_(state);
      const current = leaders.get(key);
      if (!current || getLethalAutoDuplicateNameCount_(state) < getLethalAutoDuplicateNameCount_(current)) {
        leaders.set(key, state);
      }
    }
    const leaderSet = new Set(leaders.values());
    const variants = sorted.filter(state => !leaderSet.has(state));
    return [...leaders.values(), ...variants].slice(0, LETHAL_PLANNER_AUTO_BEAM_WIDTH);
  }

  function expandLethalPlannerAutoGroup_(group) {
    const variants = [{ total: 0, items: [] }];
    let frontier = [{ total: 0, items: [] }];
    for (let usedCount = 1; usedCount <= group.count; usedCount += 1) {
      const nextByKey = new Map();
      for (const state of frontier) {
        if (state.total >= LETHAL_PLANNER_TARGET && hasValidLethalPlannerAutoBuffs_(state.items)) continue;
        for (const source of group.sources) {
          const total = state.total + source.value;
          const items = [...state.items, source];
          const key = items
            .map(item => item.sourceVariantKey || `${item.sourceKey}:${item.display || item.value}`)
            .sort()
            .join(',');
          if (!nextByKey.has(key)) nextByKey.set(key, { total, items });
        }
      }
      frontier = [...nextByKey.values()];
      variants.push(...frontier);
      if (frontier.length === 0) break;
    }
    return variants;
  }

  // 自動生成では同じカードの使用枚数を制限する。繰り返し効果は従来どおり1枚として数える。
  function hasValidLethalPlannerAutoBuffs_(items, cardCopyLimits = new Map(), allowIncomplete = false) {
    if (!allowIncomplete && !items.some(item => item.type !== 'buff')) return false;
    const attackCounts = new Map();
    const lethalBuffCounts = new Map();
    const copyUseCounts = new Map();
    const triggerUseCounts = new Map();
    const deckCounts = new Map();
    const countedRepeatCopies = new Set();
    const countedRepeatTriggers = new Set();
    for (const item of items) {
      deckCounts.set(item.cardId, Math.max(deckCounts.get(item.cardId) || 0, item.deckCount || 0));
      const repeatKey = item.isRepeat ? item.sourceKey : null;
      if (
        item.sourceKind !== 'lethalBuff' &&
        (!repeatKey || !countedRepeatCopies.has(repeatKey))
      ) {
        copyUseCounts.set(item.cardId, (copyUseCounts.get(item.cardId) || 0) + 1);
        if (repeatKey) countedRepeatCopies.add(repeatKey);
      }
      if (
        (item.sourceKind === 'lethalBuff' || item.lethalBurnValue != null) &&
        (!repeatKey || !countedRepeatTriggers.has(repeatKey))
      ) {
        triggerUseCounts.set(item.cardId, (triggerUseCounts.get(item.cardId) || 0) + 1);
        if (repeatKey) countedRepeatTriggers.add(repeatKey);
      }
      const counts = item.sourceKind === 'attack' && item.lethalBurnValue == null
        ? attackCounts
        : item.sourceKind === 'lethalBuff'
          ? lethalBuffCounts
          : null;
      if (!counts) continue;
      counts.set(item.cardId, (counts.get(item.cardId) || 0) + 1);
    }
    return (allowIncomplete || [...lethalBuffCounts].every(([cardId, count]) =>
      (attackCounts.get(cardId) || 0) >= count
    )) && [...deckCounts].every(([cardId, deckCount]) =>
      Math.max(
        copyUseCounts.get(cardId) || 0,
        triggerUseCounts.get(cardId) || 0
      ) <= Math.min(deckCount, cardCopyLimits.get(cardId) ?? deckCount)
    );
  }

  function createLethalPlannerSelection_(source) {
    const candidateKey = source.candidateKey || getLethalPlannerCandidateKey_(source.type, source.value);
    const selection = {
      stepId: ++lethalPlannerStepId,
      key: candidateKey,
      type: source.type,
      value: source.value,
      display: source.display || String(source.value),
      attackValue: source.attackValue ?? null,
      lethalBurnValue: source.lethalBurnValue ?? null,
      cardId: source.cardId,
      cardName: source.cardName,
      sourceKey: source.sourceKey,
      sourceKind: source.sourceKind,
      isRepeat: source.isRepeat,
      autoOptionKeys: new Set(
        [...(lethalPlannerCandidates.get(candidateKey)?.sources.values() || [])]
          .map(candidateSource => getLethalPlannerAutoOptionKey_(candidateSource))
          .filter(optionKey =>
            !(allowedAutoLethalOptions instanceof Set) ||
            allowedAutoLethalOptions.has(optionKey)
          )
      ),
    };
    // 手動で選んだ自動生成対象外のカードも、確定後の割り当てで有効なままにする。
    selection.autoOptionKeys.add(getLethalPlannerAutoOptionKey_(source));
    if (source.sourceKind === 'attack') {
      const candidate = lethalPlannerCandidates.get(candidateKey);
      selection.candidateSources = [...(candidate?.sources.values() || [])]
        .filter(candidateSource => candidateSource.sourceKind === 'attack')
        .map(candidateSource => ({
          cardId: candidateSource.cardId,
          cardName: candidateSource.cardName,
          sourceKey: candidateSource.sourceKey,
          count: candidateSource.count,
          isRepeat: candidateSource.isRepeat,
        }));
      selection.locked = false;
    }
    return selection;
  }

  function buildLethalPlannerAutoSelections_(items) {
    const selections = items.map(createLethalPlannerSelection_);
    const availableAttacks = new Map();
    for (const selection of selections) {
      if (selection.sourceKind !== 'attack' || selection.lethalBurnValue != null) continue;
      if (!availableAttacks.has(selection.cardId)) availableAttacks.set(selection.cardId, []);
      availableAttacks.get(selection.cardId).push(selection);
    }
    for (const selection of selections) {
      if (selection.sourceKind !== 'lethalBuff') continue;
      const attackSelection = availableAttacks.get(selection.cardId)?.shift();
      if (!attackSelection) return null;
      attackSelection.locked = true;
      selection.linkedAttackStepId = attackSelection.stepId;
    }
    return selections;
  }

  function generateLethalPlannerAutoPlans_(enabledOptionKeys, repeatCounts, cardCopyLimits = new Map()) {
    let statesByTotal = new Map([[0, [{ total: 0, items: [] }]]]);
    for (const group of getLethalPlannerAutoSourceGroups_(enabledOptionKeys, repeatCounts, cardCopyLimits)) {
      const variants = expandLethalPlannerAutoGroup_(group);
      const nextByTotal = new Map();
      for (const states of statesByTotal.values()) {
        for (const state of states) {
          for (const variant of variants) {
            // 成立したプランには追加せず、必要打点を超える一撃も候補に残す。
            if (variant.items.length && state.total >= LETHAL_PLANNER_TARGET && hasValidLethalPlannerAutoBuffs_(state.items)) continue;
            const total = state.total + variant.total;
            const items = [...state.items, ...variant.items];
            // 発動元が後から加わる可能性を残しつつ、枚数超過は探索の段階で除外する。
            if (!hasValidLethalPlannerAutoBuffs_(items, cardCopyLimits, true)) continue;
            if (!nextByTotal.has(total)) nextByTotal.set(total, []);
            nextByTotal.get(total).push({ total, items });
          }
        }
      }
      statesByTotal = new Map(
        [...nextByTotal].map(([total, states]) => [total, trimLethalPlannerAutoStates_(states)])
      );
    }

    const plans = [];
    for (const [total, states] of statesByTotal) {
      if (total < LETHAL_PLANNER_TARGET) continue;
      for (const state of states) {
        if (!hasValidLethalPlannerAutoBuffs_(state.items, cardCopyLimits)) continue;
        // グループの探索順にかかわらず、不要な追加打点を含む候補を除く。
        const hasRedundantStep = state.items.some((item, index) =>
          total - item.value >= LETHAL_PLANNER_TARGET &&
          hasValidLethalPlannerAutoBuffs_(state.items.filter((_, itemIndex) => itemIndex !== index), cardCopyLimits)
        );
        if (!hasRedundantStep) plans.push(state);
      }
    }
    return groupLethalAutoPlans_(deduplicateLethalPlannerAutoPlans_(plans));
  }

  function applyLethalPlannerAutoPlan_(plan) {
    lethalPlannerPickerStepId = null;
    lethalPlannerReordering = false;
    lethalPlannerStepId = 0;
    lethalPlannerOrderStepId = null;
    const selections = buildLethalPlannerAutoSelections_(plan.items);
    if (!selections) return;
    for (const selection of selections) selection.pinnedCardId = selection.cardId;
    lethalPlannerAutoFilterActive = allowedAutoLethalOptions instanceof Set;
    lethalPlannerSelections.splice(0, lethalPlannerSelections.length, ...selections);
    lethalPlannerCardSelections.clear();
    renderLethalPlanner_();
  }

  function loadLethalPlannerPlanForEditing_(plan) {
    const steps = plan?.variants?.[0]?.steps;
    if (!Array.isArray(steps) || steps.length === 0) return false;
    lethalPlannerStepId = 0;
    lethalPlannerOrderStepId = null;
    const selections = buildLethalPlannerAutoSelections_(steps);
    if (!selections || selections.some(selection => !selection.cardId)) return false;
    for (const selection of selections) {
      selection.pinnedCardId = selection.cardId;
      delete selection.autoOptionKeys;
    }
    lethalPlannerPickerStepId = null;
    lethalPlannerReordering = false;
    lethalPlannerAutoFilterActive = false;
    lethalPlannerSelections.splice(0, lethalPlannerSelections.length, ...selections);
    lethalPlannerCardSelections.clear();
    renderLethalPlanner_();
    return true;
  }

  // 防御成功時に実際に打点・バフを生む効果だけに条件名を付ける。
  function getLethalConditionLabel_(source) {
    if (source.requiresAttack || source.lethalBurnValue != null) return '攻撃成功';
    if (source.sourceKind !== 'freeBuff' && source.sourceKind !== 'freeBurn') return '';
    const card = getCard(source.cardId);
    if (card?.type !== 'ブロッカー') return '';
    const effectMatches = text => source.sourceKind === 'freeBuff'
      ? /パワー.{0,24}(増やす|増加|上げる)/.test(text)
      : /ライフ.{0,24}(減らす|減少|ダメージ)/.test(text);
    const matchingEffects = [1, 2].filter(index => effectMatches(String(card['effect_text' + index] || '')));
    return matchingEffects.length && matchingEffects.every(index =>
      String(card['effect_name' + index] || '').includes('防御成功')) ? '防御成功' : '';
  }

  function getLethalAutoFilterOptionLabel_(source) {
    const repeatSuffix = source.isRepeat ? '（繰り返し）' : '';
    if (source.lethalBurnValue != null) {
      return `攻撃+バーン ${source.detailDisplay}${repeatSuffix}`;
    }
    if (source.sourceKind === 'attack') return `攻撃 ${source.display}${repeatSuffix}`;
    if (source.sourceKind === 'freeBurn') return `バーン ${source.value}${repeatSuffix}`;
    if (source.sourceKind === 'freeBuff') return `バフ +${source.value}${repeatSuffix}`;
    if (source.sourceKind === 'lethalBuff') {
      return `攻撃成功バフ +${source.value}${repeatSuffix}`;
    }
    return `${source.display || source.value}${repeatSuffix}`;
  }

  function getLethalAutoFilterCardGroups_() {
    const groups = new Map();
    for (const candidate of lethalPlannerCandidates.values()) {
      for (const source of candidate.sources.values()) {
        if (!groups.has(source.cardId)) {
          groups.set(source.cardId, {
            cardId: source.cardId,
            cardName: source.cardName,
            count: source.deckCount,
            deckOrder: source.deckOrder,
            options: new Map(),
          });
        }
        const optionKey = getLethalPlannerAutoOptionKey_(source);
        if (!groups.get(source.cardId).options.has(optionKey)) {
          groups.get(source.cardId).options.set(optionKey, {
            key: optionKey,
            source,
            label: getLethalAutoFilterOptionLabel_(source),
          });
        }
      }
    }

    for (const group of groups.values()) {
      const options = [...group.options.values()];
      for (const option of options) {
        const source = option.source;
        option.defaultChecked =
          !source.defaultOff &&
          !source.isRepeat &&
          source.lethalBurnValue == null &&
          source.sourceKind !== 'lethalBuff' &&
          (
            source.sourceKind === 'attack' ||
            source.sourceKind === 'freeBurn' ||
            source.sourceKind === 'freeBuff'
          ) &&
          source.isMinimumValue;
      }
    }

    return [...groups.values()].sort((a, b) => {
      const comparison = window.compareCards?.(getCard(a.cardId), getCard(b.cardId));
      if (Number.isFinite(comparison) && comparison !== 0) return comparison;
      return a.deckOrder - b.deckOrder || a.cardName.localeCompare(b.cardName, 'ja');
    });
  }

  function closeLethalAutoFilterModal_() {
    if (!lethalAutoFilterModal) return;
    clearTimeout(lethalAutoPreviewTimer);
    lethalAutoFilterModal.hidden = true;
    document.body.classList.remove('lethal-auto-filter-open');
    lethalAutoFilterLastFocus?.focus?.();
    lethalAutoFilterLastFocus = null;
  }

  function getLethalAutoFilterChipLabel_(source) {
    const repeatSuffix = source.isRepeat ? '↻' : '';
    if (source.lethalBurnValue != null || source.sourceKind === 'attack') {
      return `⚔${source.lethalBurnValue != null ? source.detailDisplay : source.display}${repeatSuffix}`;
    }
    if (source.sourceKind === 'freeBurn') return `🔥${source.value}${repeatSuffix}`;
    if (source.sourceKind === 'freeBuff' || source.sourceKind === 'lethalBuff') {
      return `✨+${source.value}${repeatSuffix}`;
    }
    return `${source.display || source.value}${repeatSuffix}`;
  }

  function getLethalAutoFilterSummaryOrder_(source) {
    if (source.lethalBurnValue != null || source.sourceKind === 'attack') {
      return { category: 0, value: source.value };
    }
    if (source.sourceKind === 'freeBurn') return { category: 1, value: source.value };
    if (source.sourceKind === 'freeBuff' || source.sourceKind === 'lethalBuff') {
      return { category: 2, value: source.value };
    }
    return { category: 3, value: source.value };
  }

  function resetLethalAutoFilterChecks_(mode) {
    if (!lethalAutoFilterModal) return;
    lethalAutoFilterModal.querySelectorAll('[data-lethal-auto-option]').forEach(input => {
      if (mode === 'all') input.checked = true;
      else if (mode === 'none') input.checked = false;
      else input.checked = input.dataset.defaultChecked === 'true';
    });
    if (mode === 'default') {
      lethalAutoFilterModal.querySelectorAll('[data-lethal-auto-card-copy-count]').forEach(select => {
        select.value = select.dataset.deckCount;
      });
      syncLethalAutoCopyAdjustmentButton_();
    }
    syncLethalAutoRepeatSelects_();
    queueLethalAutoPreview_();
  }

  // 同じカードの通常攻撃がすべてオフなら、攻撃成功効果も自動的に解除する。
  function syncLethalAutoAttackDependencies_() {
    if (!lethalAutoFilterModal) return;
    const inputs = [...lethalAutoFilterModal.querySelectorAll('[data-lethal-auto-option]')];
    const enabledAttackCards = new Set(inputs.filter(input =>
      input.checked && input.dataset.lethalAutoPlainAttack === 'true'
    ).map(input => input.dataset.lethalAutoCardId));
    for (const input of inputs) {
      if (input.dataset.lethalAutoRequiresAttack !== 'true') continue;
      const blocked = !enabledAttackCards.has(input.dataset.lethalAutoCardId);
      if (blocked) input.checked = false;
      input.disabled = blocked;
    }
  }

  function syncLethalAutoRepeatSelects_() {
    if (!lethalAutoFilterModal) return;
    syncLethalAutoAttackDependencies_();
    lethalAutoFilterModal.querySelectorAll('[data-lethal-auto-repeat-count]').forEach(select => {
      const input = select.closest('.lethal-auto-filter-card__option')
        ?.querySelector('[data-lethal-auto-option]');
      select.disabled = !input?.checked;
    });
  }


  // 枚数調整の表示切り替えは、条件そのものを変更しない。
  function setLethalAutoCopyAdjustment_(active) {
    const modal = lethalAutoFilterModal;
    if (!modal) return;
    modal.classList.toggle('is-copy-adjusting', active);
    modal.querySelector('[data-lethal-auto-copy-adjust]')?.setAttribute('aria-pressed', String(active));
  }

  function syncLethalAutoCopyAdjustmentButton_() {
    const modal = lethalAutoFilterModal;
    if (!modal) return;
    const changed = new Set();
    for (const select of modal.querySelectorAll('[data-lethal-auto-card-copy-count]')) {
      if (Number(select.value) < Number(select.dataset.deckCount)) changed.add(select.dataset.cardId);
    }
    const button = modal.querySelector('[data-lethal-auto-copy-adjust]');
    if (!button) return;
    button.classList.toggle('has-copy-adjustment', changed.size > 0);
    button.title = changed.size ? '枚数調整済み：' + changed.size + '種類' : 'カードごとの最大使用枚数を調整';
  }

  function getLethalAutoDraft_(modal) {
    const enabledOptionKeys = new Set();
    const repeatCounts = new Map();
    for (const input of modal.querySelectorAll('[data-lethal-auto-option]')) {
      if (input.checked && !input.disabled) enabledOptionKeys.add(input.value);
      const select = input.closest('.lethal-auto-filter-card__option')
        ?.querySelector('[data-lethal-auto-repeat-count]');
      if (select) repeatCounts.set(input.value, Number(select.value));
    }
    const cardCopyLimits = new Map();
    for (const select of modal.querySelectorAll('[data-lethal-auto-card-copy-count]')) {
      const count = Number(select.value);
      if (Number.isInteger(count) && count >= 1 && count < Number(select.dataset.deckCount)) {
        cardCopyLimits.set(select.dataset.cardId, count);
      }
    }
    return { enabledOptionKeys, repeatCounts, cardCopyLimits };
  }

  // 条件を変えても、候補を押すまでは現在の式と保存済み条件を変更しない。
  function queueLethalAutoPreview_() {
    const modal = lethalAutoFilterModal;
    const results = modal.querySelector('[data-lethal-auto-candidates]');
    const status = modal.querySelector('[data-lethal-auto-status]');
    clearTimeout(lethalAutoPreviewTimer);
    results.replaceChildren();
    status.textContent = '候補を計算中…';
    lethalAutoPreviewTimer = setTimeout(() => {
      if (modal.hidden) return;
      const { enabledOptionKeys, repeatCounts, cardCopyLimits } = getLethalAutoDraft_(modal);
      const groups = generateLethalPlannerAutoPlans_(enabledOptionKeys, repeatCounts, cardCopyLimits);
      status.textContent = groups.length
        ? ''
        : '30点以上の候補が見つかりませんでした。';
      groups.forEach((group, index) => results.appendChild(renderLethalAutoFormula_(group, index, enabledOptionKeys, repeatCounts, cardCopyLimits)));
    }, 100);
  }

  function createLethalAutoCardTile_(item, label, interactive = true) {
    const card = document.createElement(interactive ? 'button' : 'div');
    if (interactive) card.type = 'button';
    card.className = 'lethal-auto-filter-modal__candidate-card';
    if (!interactive) {
      card.classList.add('is-preview');
      card.setAttribute('role', 'img');
    }
    const damage = getLethalAutoFilterChipLabel_(item);
    const name = item.cardName || getCard(item.cardId)?.name || item.cardId;
    card.setAttribute('aria-label', label + '：' + name + ' ' + damage);
    card.title = name + ' ' + damage;
    const image = document.createElement('img');
    image.src = imgSrcOf(item.cardId);
    image.alt = '';
    image.loading = 'lazy';
    image.addEventListener('error', () => { image.src = FALLBACK_IMG; }, { once: true });
    const value = document.createElement('span');
    value.textContent = damage;
    card.append(image, value);
    return card;
  }

  function canUseLethalAutoFormulaItems_(items, sourceLimits, cardCopyLimits) {
    if (!hasValidLethalPlannerAutoBuffs_(items, cardCopyLimits)) return false;
    const used = new Map();
    for (const item of items) {
      const count = (used.get(item.sourceKey) || 0) + 1;
      if (count > (sourceLimits.get(item.sourceKey) || 0)) return false;
      used.set(item.sourceKey, count);
    }
    return true;
  }

  function renderLethalAutoFormula_(group, index, enabledOptionKeys, repeatCounts, cardCopyLimits) {
    const formula = document.createElement('section');
    formula.className = 'lethal-auto-filter-modal__formula';
    const summary = document.createElement('h5');
    summary.className = 'lethal-auto-filter-modal__formula-heading';
    const number = document.createElement('strong');
    number.textContent = '候補' + (index + 1);
    const equation = document.createElement('span');
    equation.className = 'lethal-auto-filter-modal__equation';
    equation.textContent = group.formula + ' →';
    const total = document.createElement('strong');
    total.className = 'lethal-auto-filter-modal__total';
    total.textContent = group.total + '点';
    summary.append(number, equation, total);

    const editor = document.createElement('div');
    editor.className = 'lethal-auto-filter-modal__editor';
    const example = document.createElement('div');
    example.className = 'lethal-auto-filter-modal__example';
    const exampleLabel = document.createElement('div');
    exampleLabel.className = 'lethal-auto-filter-modal__example-label';
    exampleLabel.textContent = '組み合わせ例';
    const slots = document.createElement('div');
    slots.className = 'lethal-auto-filter-modal__candidate-cards lethal-auto-filter-modal__slots';
    example.append(exampleLabel, slots);
    const picker = document.createElement('div');
    picker.className = 'lethal-auto-filter-modal__replacements';
    picker.hidden = true;
    const pickerLabel = document.createElement('p');
    const replacementCards = document.createElement('div');
    replacementCards.className = 'lethal-auto-filter-modal__candidate-cards';
    picker.append(pickerLabel, replacementCards);
    const actions = document.createElement('div');
    actions.className = 'lethal-auto-filter-modal__formula-actions';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'lethal-auto-filter-modal__change';
    edit.textContent = 'カード変更';
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'lethal-auto-filter-modal__apply';
    apply.textContent = 'この組み合わせを使う';
    actions.append(edit, apply);
    editor.append(example, picker, actions);
    formula.append(summary, editor);

    const items = [...group.plan.items];
    let activeSlot = -1;
    const sourceGroups = getLethalPlannerAutoReplacementGroups_(repeatCounts, cardCopyLimits);
    const sourceLimits = new Map(sourceGroups.map(sourceGroup => [sourceGroup.sourceKey, sourceGroup.count]));
    const sources = sourceGroups.flatMap(sourceGroup => sourceGroup.sources);
    const pickerId = 'lethal-auto-replacements-' + index;
    picker.id = pickerId;
    edit.setAttribute('aria-controls', pickerId);

    // 通常は組み合わせ例だけを表示し、専用ボタンから変更モードに切り替える。
    function renderSlots(focusSlot = -1) {
      const editing = activeSlot >= 0;
      edit.setAttribute('aria-expanded', String(editing));
      edit.textContent = editing ? '変更を閉じる' : 'カード変更';
      slots.replaceChildren();
      items.forEach((item, slot) => {
        const tile = createLethalAutoCardTile_(item, editing ? (slot + 1) + '枠目を変更' : '組み合わせ例', editing);
        if (editing) {
          tile.setAttribute('aria-expanded', String(activeSlot === slot));
          tile.setAttribute('aria-controls', pickerId);
          const editLabel = document.createElement('span');
          editLabel.className = 'lethal-auto-filter-modal__edit-label';
          editLabel.textContent = activeSlot === slot ? '選択中' : '変更';
          editLabel.setAttribute('aria-hidden', 'true');
          tile.appendChild(editLabel);
          tile.addEventListener('click', () => {
            activeSlot = slot;
            renderSlots(slot);
            renderReplacements();
          });
        }
        const step = document.createElement('span');
        step.className = 'lethal-auto-filter-modal__slot';
        step.appendChild(tile);
        if (slot < items.length - 1) {
          const arrow = document.createElement('span');
          arrow.className = 'lethal-auto-filter-modal__step-arrow';
          arrow.setAttribute('aria-hidden', 'true');
          arrow.textContent = '→';
          step.appendChild(arrow);
        }
        slots.appendChild(step);
      });
      slots.children[focusSlot]?.firstElementChild?.focus();
    }

    function renderReplacements() {
      replacementCards.replaceChildren();
      picker.hidden = activeSlot < 0;
      if (activeSlot < 0) return;
      const slot = activeSlot;
      const original = items[slot];
      pickerLabel.textContent = (slot + 1) + '枠目の差し替え候補';
      const damage = getLethalAutoFormula_({ items: [original] });
      // 点数だけでなく、攻撃・バーン・強化の内訳も維持する。
      const choices = new Map();
      for (const source of sources) {
        if (source.type !== original.type ||
            getLethalAutoFormula_({ items: [source] }) !== damage) continue;
        const key = source.cardId + '|' + getLethalAutoFilterChipLabel_(source);
        const next = [...items];
        next[slot] = source;
        const usable = canUseLethalAutoFormulaItems_(next, sourceLimits, cardCopyLimits);
        const current = source.sourceVariantKey === original.sourceVariantKey;
        if (!choices.has(key) || current || (usable && !choices.get(key).usable)) {
          choices.set(key, { source, usable, current });
        }
      }
      for (const { source, usable, current } of choices.values()) {
        const tile = createLethalAutoCardTile_(source, current ? '選択中' : '差し替える');
        tile.setAttribute('aria-pressed', String(current));
        tile.disabled = !usable;
        if (!usable) tile.title += '（枚数または発動条件を満たさない）';
        tile.addEventListener('click', () => {
          if (!usable) return;
          items[slot] = source;
          // 続けて別の枠も変更できるよう、変更モードは維持する。
          renderSlots(slot);
          renderReplacements();
        });
        replacementCards.appendChild(tile);
      }
    }

    edit.addEventListener('click', () => {
      activeSlot = activeSlot < 0 ? 0 : -1;
      renderSlots(activeSlot);
      renderReplacements();
    });
    renderSlots();
    apply.addEventListener('click', () => {
      if (!canUseLethalAutoFormulaItems_(items, sourceLimits, cardCopyLimits)) return;
      allowedAutoLethalOptions = enabledOptionKeys;
      allowedAutoLethalRepeatCounts = repeatCounts;
      allowedAutoLethalCardCopyLimits = cardCopyLimits;
      closeLethalAutoFilterModal_();
      applyLethalPlannerAutoPlan_({ total: group.total, items });
    });
    return formula;
  }

  function ensureLethalAutoFilterModal_() {
    if (lethalAutoFilterModal?.isConnected) return lethalAutoFilterModal;
    const modal = document.createElement('div');
    modal.className = 'lethal-auto-filter-modal';
    modal.hidden = true;
    modal.innerHTML = `
      <section class="lethal-auto-filter-modal__dialog" role="dialog" aria-modal="true"
        aria-labelledby="lethal-auto-filter-title" aria-describedby="lethal-auto-filter-description">
        <header class="lethal-auto-filter-modal__header">
          <div>
            <h3 id="lethal-auto-filter-title">自動リーサル</h3>
            <p id="lethal-auto-filter-description">カードをON/OFFして、自動生成に含める打点を選択。</p>
          </div>
          <button type="button" class="lethal-auto-filter-modal__close"
            data-lethal-auto-close aria-label="閉じる">×</button>
        </header>
        <div class="lethal-auto-filter-modal__bulk">
          <button type="button" data-lethal-auto-check="all">すべて選択</button>
          <button type="button" data-lethal-auto-check="none">すべて解除</button>
          <button type="button" data-lethal-auto-check="default">リセット</button>
          <button type="button" data-lethal-auto-copy-adjust aria-pressed="false">枚数調整</button>
        </div>
        <div class="lethal-auto-filter-modal__body">
          <div class="lethal-auto-filter-modal__cards" data-lethal-auto-cards></div>
          <section class="lethal-auto-filter-modal__results" aria-labelledby="lethal-auto-candidates-title">
            <h4 id="lethal-auto-candidates-title">リーサル候補</h4>
            <p role="status" data-lethal-auto-status></p>
            <div class="lethal-auto-filter-modal__candidates" data-lethal-auto-candidates></div>
          </section>
        </div>
      </section>
    `;
    modal.addEventListener('click', event => {
      if (event.target === modal || event.target.closest('[data-lethal-auto-close]')) {
        closeLethalAutoFilterModal_();
        return;
      }
      const copyButton = event.target.closest('[data-lethal-auto-copy-adjust]');
      if (copyButton) {
        setLethalAutoCopyAdjustment_(copyButton.getAttribute('aria-pressed') !== 'true');
        return;
      }
      const checkButton = event.target.closest('[data-lethal-auto-check]');
      if (checkButton) {
        resetLethalAutoFilterChecks_(checkButton.dataset.lethalAutoCheck);
        return;
      }
    });
    modal.addEventListener('change', event => {
      if (event.target.matches('[data-lethal-auto-card-copy-count]')) {
        // 同じカードが複数の打点行に表示されていても、枚数上限は共通。
        const changed = event.target;
        modal.querySelectorAll('[data-lethal-auto-card-copy-count]').forEach(select => {
          if (select.dataset.cardId === changed.dataset.cardId) select.value = changed.value;
        });
        syncLethalAutoCopyAdjustmentButton_();
        queueLethalAutoPreview_();
        return;
      }
      if (event.target.matches('[data-lethal-auto-option], [data-lethal-auto-repeat-count]')) {
        syncLethalAutoRepeatSelects_();
        queueLethalAutoPreview_();
      }
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !modal.hidden) closeLethalAutoFilterModal_();
    });
    document.body.appendChild(modal);
    lethalAutoFilterModal = modal;
    return modal;
  }

  function openLethalAutoFilterModal_(trigger) {
    const modal = ensureLethalAutoFilterModal_();
    const cardsContainer = modal.querySelector('[data-lethal-auto-cards]');
    cardsContainer.replaceChildren();
    const groups = getLethalAutoFilterCardGroups_();
    // 生成条件は従来どおりカードと手段の組で保存し、見た目だけ打点別に並べる。
    const damageGroups = new Map();
    for (const group of groups) {
      for (const option of group.options.values()) {
        const label = getLethalAutoFilterChipLabel_(option.source);
        const order = getLethalAutoFilterSummaryOrder_(option.source);
        const key = order.category + '|' + label;
        if (!damageGroups.has(key)) damageGroups.set(key, { label, ...order, entries: [] });
        damageGroups.get(key).entries.push({ ...option, cardId: group.cardId, cardName: group.cardName });
      }
    }

    const sorted = [...damageGroups.values()].sort((a, b) =>
      a.category - b.category || a.value - b.value || a.label.localeCompare(b.label, 'ja')
    );
    for (const damage of sorted) {
      const row = document.createElement('div');
      row.className = 'lethal-planner__picker-column lethal-auto-filter-damage';
      row.classList.toggle('is-wide', damage.label.length > 5 || damage.entries.some(option => option.source.isRepeat));
      const value = document.createElement('span');
      value.className = 'lethal-auto-filter-damage__value';
      value.textContent = damage.label;
      row.appendChild(value);
      const cardRow = document.createElement('div');
      cardRow.className = 'lethal-planner__picker-card-row';

      for (const option of damage.entries) {
        const control = document.createElement('div');
        control.className = 'lethal-auto-filter-card__option lethal-auto-filter-damage__option';
        const label = document.createElement('label');
        label.className = 'lethal-auto-filter-damage__toggle';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = option.key;
        input.checked = allowedAutoLethalOptions instanceof Set
          ? allowedAutoLethalOptions.has(option.key)
          : option.defaultChecked;
        input.dataset.defaultChecked = String(option.defaultChecked);
        input.dataset.lethalAutoCardId = option.cardId;
        input.dataset.lethalAutoRequiresAttack = String(option.source.requiresAttack === true);
        input.dataset.lethalAutoPlainAttack = String(option.source.sourceKind === 'attack' && option.source.lethalBurnValue == null);



        input.setAttribute('data-lethal-auto-option', '');
        input.setAttribute('aria-label', option.cardName + ' ' + option.label);
        label.title = option.cardName + ' ' + option.label;

        const image = document.createElement('img');
        image.src = imgSrcOf(option.cardId);
        image.alt = '';
        image.loading = 'lazy';
        image.addEventListener('error', () => { image.src = FALLBACK_IMG; }, { once: true });
        label.append(input, image);
        const conditionLabel = getLethalConditionLabel_(option.source);
        if (conditionLabel) {
          const condition = document.createElement('span');
          condition.className = 'lethal-auto-filter-damage__condition';
          condition.textContent = conditionLabel;
          label.appendChild(condition);
        }
        control.appendChild(label);

        // 複数枚入っているカードだけ、画像とは別に最大使用枚数を操作できる。
        if (option.source.deckCount > 1) {
          const select = document.createElement('select');
          select.className = 'lethal-auto-filter-damage__copy-count';
          select.setAttribute('data-lethal-auto-card-copy-count', '');
          select.setAttribute('aria-label', option.cardName + 'の最大使用枚数');
          select.dataset.cardId = option.cardId;
          select.dataset.deckCount = String(option.source.deckCount);
          for (let count = 1; count <= option.source.deckCount; count += 1) {
            const item = document.createElement('option');
            item.value = String(count);
            item.textContent = count + '枚';
            select.appendChild(item);
          }
          select.value = String(Math.min(option.source.deckCount, allowedAutoLethalCardCopyLimits.get(option.cardId) ?? option.source.deckCount));
          control.appendChild(select);
        }

        if (option.source.isRepeat) {
          const repeatControl = document.createElement('span');
          repeatControl.className = 'lethal-auto-filter-card__repeat-control';
          const select = document.createElement('select');
          select.setAttribute('data-lethal-auto-repeat-count', '');
          select.setAttribute('aria-label', option.cardName + ' ' + option.label + 'の最大繰り返し回数');
          for (let count = 1; count <= option.source.count; count += 1) {
            const item = document.createElement('option');
            item.value = String(count);
            item.textContent = String(count);
            select.appendChild(item);
          }
          select.value = String(allowedAutoLethalRepeatCounts.get(option.key) ||
            Math.min(LETHAL_PLANNER_DEFAULT_REPEAT_COUNT, option.source.count));
          repeatControl.append('最大', select, '回');
          control.appendChild(repeatControl);
        }
        cardRow.appendChild(control);
      }
      row.appendChild(cardRow);
      cardsContainer.appendChild(row);
    }
    if (sorted.length === 0) cardsContainer.textContent = '選べる打点がありません。';
    setLethalAutoCopyAdjustment_(false);
    syncLethalAutoCopyAdjustmentButton_();
    syncLethalAutoRepeatSelects_();


    lethalAutoFilterLastFocus = trigger?.getClientRects().length ? trigger : document.activeElement;
    modal.hidden = false;
    document.body.classList.add('lethal-auto-filter-open');
    modal.querySelector('[data-lethal-auto-close]')?.focus();
    modal.querySelector('.lethal-auto-filter-modal__body').scrollTop = 0;
    queueLethalAutoPreview_();
  }

  function usesLethalPlannerPicker_() {
    return Boolean(document.getElementById('lethal-planner-picker'));
  }

  function appendLethalPlannerChip_(container, selection, selectionIndex, isBuff) {
    const isPickerChip = Boolean(container.closest('#lethal-planner-expression')) || container.dataset.lethalPickerChip === 'true';
    const editsDamage = isPickerChip && usesLethalPlannerPicker_() && !lethalPlannerReordering;
    const chip = document.createElement('span');
    chip.className = `lethal-planner__term${isBuff ? ' lethal-planner__term--buff' : ''}`;
    chip.draggable = !(isPickerChip && usesLethalPlannerPicker_()) && window.matchMedia?.('(pointer: fine)').matches !== false;
    chip.dataset.lethalSelectionIndex = String(selectionIndex);

    const type = lethalPlannerTypes.find(item => item.key === selection.type);
    const order = document.createElement('button');
    order.type = 'button';
    order.className = 'lethal-planner__term-order';
    order.dataset.lethalSelectionIndex = String(selectionIndex);
    order.disabled = lethalPlannerSelections.length < 2;
    order.setAttribute('aria-pressed', String(selection.stepId === lethalPlannerOrderStepId));
    order.setAttribute('aria-label', `${selectionIndex + 1}番目、${type?.label || selection.type} ${selection.display || selection.value}、${selection.stepId === lethalPlannerOrderStepId ? '選択中、もう一度押すと解除' : lethalPlannerOrderStepId != null ? '選択中の数値枠と交換' : '順番変更の元を選択'}`);
    if (editsDamage) {
      order.disabled = false;
      order.dataset.lethalEdit = String(selection.stepId);
      order.removeAttribute('aria-pressed');
      order.setAttribute('aria-expanded', String(lethalPlannerPickerStepId === selection.stepId));
      order.setAttribute('aria-controls', 'lethal-planner-picker');
      order.setAttribute('aria-label', (selectionIndex + 1) + '番目、' + (type?.label || '') + ' ' + (selection.display || selection.value) + 'を変更');
    }
    if (isPickerChip && usesLethalPlannerPicker_() && lethalPlannerReordering) {
      const isSelected = selection.stepId === lethalPlannerOrderStepId;
      order.setAttribute('aria-label', (selectionIndex + 1) + '番目、' + (type?.label || '') + ' ' + (selection.display || selection.value) + (isSelected ? '、選択中。もう一度押して解除' : lethalPlannerOrderStepId != null ? '、選択中のカードと交換' : 'を移動する'));
    }
    chip.classList.toggle('is-order-selected', selection.stepId === lethalPlannerOrderStepId);
    chip.classList.toggle('is-damage-editing', editsDamage && lethalPlannerPickerStepId === selection.stepId);
    const number = document.createElement('span');
    number.className = 'lethal-planner__term-number';
    number.textContent = String(selectionIndex + 1);
    number.setAttribute('aria-hidden', 'true');
    const icon = document.createElement('span');
    icon.className = 'lethal-planner__term-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = type?.icon || '';
    const value = document.createElement('span');
    value.className = 'lethal-planner__term-value';
    value.textContent = isBuff ? `(+${selection.value})` : (selection.display || String(selection.value));
    if (isPickerChip && usesLethalPlannerPicker_()) {
      if (isBuff) value.textContent = '+' + selection.value;
      order.append(icon, value);
    } else {
      order.append(number, icon, value);
    }
    if (isPickerChip && usesLethalPlannerPicker_() && selection.pinnedCardId) {
      const thumb = document.createElement('img');
      thumb.className = 'lethal-planner__term-card';
      thumb.src = imgSrcOf(selection.pinnedCardId);
      thumb.alt = '';
      thumb.addEventListener('error', () => { thumb.src = FALLBACK_IMG; }, { once: true });
      order.appendChild(thumb);
      order.setAttribute('aria-label', order.getAttribute('aria-label') + '（' + selection.cardName + '）');
    }
    chip.appendChild(order);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'lethal-planner__term-remove';
    remove.dataset.lethalSelectionIndex = String(selectionIndex);
    remove.setAttribute('aria-label', `${selection.display || selection.value}を式から削除`);
    remove.textContent = '×';
    chip.appendChild(remove);
    container.appendChild(chip);
  }

  function appendLethalPlannerGap_(container, gap, selectedIndex) {
    // 選択枠の直前・直後は移動しても順序が変わらないため表示しない。
    if (selectedIndex < 0 || gap === selectedIndex || gap === selectedIndex + 1) return;
    if (gap === 0) container.classList.add('has-start-gap');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `lethal-planner__order-gap${gap === 0 ? ' lethal-planner__order-gap--start' : ''}`;
    button.dataset.lethalGap = String(gap);
    const destination = gap > selectedIndex ? gap - 1 : gap;
    button.setAttribute('aria-label', `選択した枠を${destination + 1}番目へ挿入（${gap === 0 ? '先頭' : gap === lethalPlannerSelections.length ? '末尾' : gap + '番目の枠の後'}）`);
    button.title = button.getAttribute('aria-label');
    const arrow = document.createElement('span');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" focusable="false"><path d="M3 10 L12 2 L21 10 L16 10 L16 22 L8 22 L8 10 Z" fill="white" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/></svg>';
    button.appendChild(arrow);
    container.appendChild(button);
  }

  function appendLethalPlannerSeparator_(container) {
    const separator = document.createElement('span');
    separator.className = 'lethal-planner__operator';
    separator.textContent = '→';
    separator.setAttribute('aria-hidden', 'true');
    container.appendChild(separator);
  }

  function supportsLethalCandidateTooltip_() {
    return window.matchMedia?.('(hover: hover) and (pointer: fine)').matches === true;
  }

  function ensureLethalCandidateTooltip_() {
    if (lethalCandidateTooltip?.isConnected) return lethalCandidateTooltip;
    const tooltip = document.createElement('div');
    tooltip.className = 'lethal-candidate-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.setAttribute('aria-hidden', 'true');
    tooltip.hidden = true;
    document.body.appendChild(tooltip);
    lethalCandidateTooltip = tooltip;
    return tooltip;
  }

  function hideLethalCandidateTooltip_() {
    if (lethalCandidateTooltipTimer !== null) {
      window.clearTimeout(lethalCandidateTooltipTimer);
      lethalCandidateTooltipTimer = null;
    }
    lethalCandidateTooltipButton = null;
    if (!lethalCandidateTooltip) return;
    lethalCandidateTooltip.hidden = true;
    lethalCandidateTooltip.setAttribute('aria-hidden', 'true');
    lethalCandidateTooltip.replaceChildren();
  }

  function getAvailableCardsForLethalCandidate_(candidate) {
    if (!candidate?.sources) return [];
    const sources = [...candidate.sources.values()];
    if (sources.some(source => source.requiresAttack)) {
      const cards = new Map();
      const previewStepId = `preview:${candidate.key}`;
      for (const source of sources) {
        if (!source.requiresAttack) {
          const previewStep = {
            stepId: previewStepId,
            key: candidate.key,
            type: candidate.type,
            value: candidate.value,
            sourceKind: source.sourceKind,
            pinnedCardId: source.cardId,
            autoOptionKeys: new Set([getLethalPlannerAutoOptionKey_(source)]),
          };
          if (canAssignLethalPlannerSteps_([...lethalPlannerSelections, previewStep], previewStepId, source.cardId)) {
            const card = getLethalPlannerStepCardOptions_(previewStep)[0];
            if (card && !cards.has(card.cd)) cards.set(card.cd, card);
          }
          continue;
        }
        for (const attackAssignment of getLethalPlannerAttackAssignments_(source)) {
          const previewStep = {
            stepId: previewStepId,
            key: candidate.key,
            type: candidate.type,
            value: candidate.value,
            display: candidate.display,
            sourceKind: source.sourceKind,
            linkedAttackStepId: attackAssignment.selection.stepId,
          };
          const resolved = resolveSelectedLethalStepCandidates_([
            ...lethalPlannerSelections,
            previewStep,
          ]).get(previewStepId);
          const possibleCards = [
            ...(resolved?.fixedCards || []),
            ...(resolved?.candidateCards || []),
          ];
          for (const card of possibleCards) {
            if (card.cd === source.cardId && !cards.has(card.cd)) cards.set(card.cd, card);
          }
        }
      }
      return [...cards.values()];
    }

    const previewStepId = `preview:${candidate.key}`;
    const previewSource = sources[0];
    const resolved = resolveSelectedLethalStepCandidates_([
      ...lethalPlannerSelections,
      {
        stepId: previewStepId,
        key: candidate.key,
        type: candidate.type,
        value: candidate.value,
        display: candidate.display,
        sourceKind: previewSource?.sourceKind || candidate.type,
        attackValue: candidate.attackValue,
        lethalBurnValue: candidate.lethalBurnValue,
      },
    ]).get(previewStepId);
    return resolved ? [...resolved.fixedCards, ...resolved.candidateCards] : [];
  }

  function positionLethalCandidateTooltip_(button, tooltip) {
    const buttonRect = button.getBoundingClientRect();
    const tooltipRect = tooltip.getBoundingClientRect();
    const viewportMargin = 8;
    const gap = 7;
    const left = Math.min(
      window.innerWidth - tooltipRect.width - viewportMargin,
      Math.max(viewportMargin, buttonRect.left + (buttonRect.width - tooltipRect.width) / 2)
    );
    const fitsBelow = buttonRect.bottom + gap + tooltipRect.height <= window.innerHeight - viewportMargin;
    const top = fitsBelow
      ? buttonRect.bottom + gap
      : Math.max(viewportMargin, buttonRect.top - tooltipRect.height - gap);
    tooltip.style.left = `${Math.round(left)}px`;
    tooltip.style.top = `${Math.round(top)}px`;
  }

  function showLethalCandidateTooltip_(button, candidate) {
    if (
      !supportsLethalCandidateTooltip_() ||
      button.disabled ||
      !button.isConnected
    ) {
      return;
    }
    let cards = getAvailableCardsForLethalCandidate_(candidate);
    if (lethalPlannerAutoFilterActive && allowedAutoLethalOptions instanceof Set) {
      const allowedCardIds = new Set(
        [...candidate.sources.values()]
          .filter(source =>
            allowedAutoLethalOptions.has(getLethalPlannerAutoOptionKey_(source))
          )
          .map(source => source.cardId)
      );
      cards = cards.filter(card => allowedCardIds.has(card.cd));
    }
    if (cards.length === 0) return;

    const tooltip = ensureLethalCandidateTooltip_();
    tooltip.replaceChildren();
    for (const card of cards.slice(0, LETHAL_CANDIDATE_TOOLTIP_MAX_CARDS)) {
      const cardItem = document.createElement('span');
      cardItem.className = 'lethal-candidate-tooltip__card';
      const image = document.createElement('img');
      image.className = 'lethal-candidate-tooltip__image';
      image.src = imgSrcOf(card.cd);
      image.alt = '';
      image.title = card.supplement ? `${card.name}: ${card.supplement}` : card.name;
      image.onerror = () => {
        if (image.dataset.fallbackApplied) return;
        image.dataset.fallbackApplied = '1';
        image.src = FALLBACK_IMG;
      };
      cardItem.appendChild(image);
      if (card.supplement) {
        const supplement = document.createElement('span');
        supplement.className = 'lethal-candidate-tooltip__supplement';
        supplement.textContent = card.supplement;
        cardItem.appendChild(supplement);
      }
      tooltip.appendChild(cardItem);
    }
    if (cards.length > LETHAL_CANDIDATE_TOOLTIP_MAX_CARDS) {
      const remainder = document.createElement('span');
      remainder.className = 'lethal-candidate-tooltip__remainder';
      remainder.textContent = `+${cards.length - LETHAL_CANDIDATE_TOOLTIP_MAX_CARDS}`;
      tooltip.appendChild(remainder);
    }

    lethalCandidateTooltipButton = button;
    tooltip.hidden = false;
    tooltip.setAttribute('aria-hidden', 'false');
    positionLethalCandidateTooltip_(button, tooltip);
  }

  function scheduleLethalCandidateTooltip_(button, candidate) {
    hideLethalCandidateTooltip_();
    if (!supportsLethalCandidateTooltip_() || button.disabled) return;
    lethalCandidateTooltipButton = button;
    lethalCandidateTooltipTimer = window.setTimeout(() => {
      lethalCandidateTooltipTimer = null;
      if (lethalCandidateTooltipButton !== button) return;
      showLethalCandidateTooltip_(button, candidate);
    }, LETHAL_CANDIDATE_TOOLTIP_DELAY);
  }

  function bindLethalCandidateTooltip_(button, candidate) {
    button.addEventListener('mouseenter', () => {
      scheduleLethalCandidateTooltip_(button, candidate);
    });
    button.addEventListener('mouseleave', hideLethalCandidateTooltip_);
    button.addEventListener('focus', () => {
      scheduleLethalCandidateTooltip_(button, candidate);
    });
    button.addEventListener('blur', hideLethalCandidateTooltip_);
  }

  // 自動生成とリセットを同じ操作列に置き、再描画では無効状態だけを更新する。
  function ensureLethalPlannerResetButton_(autoId, expressionId) {
    const auto = document.getElementById(autoId);
    if (!auto) return;
    let actions = auto.closest('.lethal-planner__actions');
    if (!actions) {
      actions = document.createElement('span');
      actions.className = 'lethal-planner__actions';
      auto.before(actions);
      actions.appendChild(auto);
    }
    let reset = actions.querySelector('.lethal-planner__numbers-reset');
    if (!reset) {
      reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'lethal-planner__numbers-reset';
      reset.textContent = '数値をリセット';
      reset.setAttribute('aria-label', '編集中の数値をリセット。登録済みプランは残ります');
      reset.addEventListener('click', () => {
        resetLethalPlannerComposer_();
        const expression = document.getElementById(expressionId);
        expression?.setAttribute('tabindex', '-1');
        expression?.focus({ preventScroll: true });
      });
      actions.appendChild(reset);
    }
    reset.disabled = lethalPlannerSelections.length === 0;
  }

  // 打点枠を置き換える場合は、いったん元の枠を除いて候補と残り枚数を計算する。
  function detachLethalPickerStep_(index) {
    const [old] = lethalPlannerSelections.splice(index, 1);
    if (old.sourceKind === 'lethalBuff') unlockLinkedLethalPlannerAttack_(old.linkedAttackStepId);
    removeOrphanedLethalPlannerBuffs_();
  }

  function renderLethalPlannerPicker_() {
    const picker = document.getElementById('lethal-planner-picker');
    const columns = document.getElementById('lethal-planner-picker-columns');
    if (!picker || !columns) return;
    picker.hidden = false;
    columns.replaceChildren();
    const index = lethalPlannerSelections.findIndex(item => item.stepId === lethalPlannerPickerStepId);
    picker.classList.toggle('is-editing', index >= 0);
    picker.classList.toggle('is-reordering', lethalPlannerReordering);
    const heading = picker.querySelector('h4');
    heading.textContent = index < 0 ? '打点候補' : (index + 1) + '番目の打点を変更';
    const original = lethalPlannerSelections.slice();
    if (index >= 0) {
      lethalPlannerSelections.splice(0, original.length, ...original.map(step => ({ ...step })));
      detachLethalPickerStep_(index);
      if (lethalPlannerSelections.length < original.length - 1) {
        heading.textContent += '（連動する効果も外れます）';
      }
    }
    try {
      const candidates = [...lethalPlannerCandidates.values()].sort((a, b) =>
        lethalPlannerTypes.findIndex(type => type.key === a.type) -
        lethalPlannerTypes.findIndex(type => type.key === b.type) || a.value - b.value
      );
      for (const candidate of candidates) {
        const type = lethalPlannerTypes.find(item => item.key === candidate.type);
        const availableCards = getAvailableCardsForLethalCandidate_(candidate);
        const availableIds = new Set(availableCards
          .filter(card => getAvailableLethalPlannerSource_(candidate, [card], card.cd))
          .map(card => card.cd));
        // 攻撃成功などの連動効果も最初から表示し、条件を満たすまでは選択不可にする。
        const cards = getLethalPlannerStepCardOptions_(candidate);
        if (cards.length === 0) continue;
        const col = document.createElement('div');
        col.className = 'lethal-planner__picker-column';
        const value = document.createElement('span');
        value.className = 'lethal-planner__picker-value';
        value.textContent = type.icon + ' ' + (type.key === 'buff' ? '+' : '') + candidate.display;
        col.appendChild(value);
        const cardRow = document.createElement('div');
        cardRow.className = 'lethal-planner__picker-card-row';
        for (const card of cards) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'lethal-planner__picker-card';
          button.dataset.lethalPick = candidate.key;
          button.dataset.lethalPickCard = card.cd;
          button.disabled = lethalPlannerReordering || !availableIds.has(card.cd);
          button.title = card.name + (card.supplement ? ' ' + card.supplement : '') + (button.disabled ? '（現在の式では選択不可）' : '');
          button.setAttribute('aria-label', card.name + 'で' + type.label + ' ' + candidate.display + (button.disabled ? 'は選択できません' : 'を選択'));
          const image = document.createElement('img');
          image.src = imgSrcOf(card.cd);
          image.alt = '';
          image.loading = 'lazy';
          image.addEventListener('error', () => { image.src = FALLBACK_IMG; }, { once: true });
          button.appendChild(image);
          const conditions = [...candidate.sources.values()]
            .filter(source => source.cardId === card.cd)
            .map(getLethalConditionLabel_);
          const conditionLabel = conditions.length && conditions.every(label => label === conditions[0]) ? conditions[0] : '';
          if (conditionLabel) {
            const condition = document.createElement('span');
            condition.className = 'lethal-planner__picker-condition';
            condition.textContent = conditionLabel;
            button.appendChild(condition);
            button.title += '（' + conditionLabel + '）';
          }
          cardRow.appendChild(button);
        }
        col.appendChild(cardRow);
        columns.appendChild(col);
      }
    } finally {
      if (index >= 0) lethalPlannerSelections.splice(0, lethalPlannerSelections.length, ...original);
    }
    if (!columns.childElementCount) columns.textContent = '追加できる打点がありません。';
  }

  function applyLethalPlannerPick_(key, cardId) {
    const requestedStepId = lethalPlannerPickerStepId;
    if (requestedStepId === null || lethalPlannerReordering || !cardId) return;
    const index = lethalPlannerSelections.findIndex(step => step.stepId === requestedStepId);
    const original = lethalPlannerSelections.slice();
    // 試算中は元の枠や連動する攻撃に変更を加えない。
    lethalPlannerSelections.splice(0, original.length, ...original.map(step => ({ ...step })));
    if (index >= 0) detachLethalPickerStep_(index);
    const candidate = lethalPlannerCandidates.get(key);
    const source = getAvailableLethalPlannerSource_(candidate, undefined, cardId);
    let selection = null;
    if (source) {
      selection = createLethalPlannerSelection_(source);
      delete selection.autoOptionKeys;
      selection.pinnedCardId = cardId;
      if (source.sourceKind === 'lethalBuff') {
        const assignment = findLethalPlannerAttackAssignment_(source);
        if (assignment) {
          const { selection: attack, candidateSource } = assignment;
          attack.cardId = candidateSource.cardId;
          attack.cardName = candidateSource.cardName;
          attack.sourceKey = candidateSource.sourceKey;
          attack.isRepeat = candidateSource.isRepeat;
          attack.locked = true;
          selection.linkedAttackStepId = attack.stepId;
        } else {
          selection = null;
        }
      }
    }
    if (selection) {
      lethalPlannerSelections.splice(index < 0 ? lethalPlannerSelections.length : Math.min(index, lethalPlannerSelections.length), 0, selection);
    }
    if (!selection || !canAssignLethalPlannerSteps_(lethalPlannerSelections)) {
      lethalPlannerSelections.splice(0, lethalPlannerSelections.length, ...original);
      document.getElementById('lethal-planner-picker-status').textContent = '現在の式では選べません。別のカードを選んでください。';
      return;
    }
    lethalPlannerAutoFilterActive = false;
    lethalPlannerCardSelections.clear();
    // 選択後も追加候補を表示し続け、連続してカードを追加できる。
    lethalPlannerPickerStepId = 0;
    renderLethalPlanner_();
    if (index < 0) {
      const buttons = [...document.querySelectorAll('#lethal-planner-picker-columns button:not(:disabled)')];
      const same = buttons.find(button => button.dataset.lethalPick === key && button.dataset.lethalPickCard === cardId);
      (same || buttons[0])?.focus({ preventScroll: true });
    } else document.querySelector('[data-lethal-edit="' + selection.stepId + '"]')?.focus({ preventScroll: true });
  }

  function renderLethalPlanner_() {
    const root = document.getElementById('lethal-planner');
    const groupsEl = document.getElementById('lethal-planner-groups');
    if (!root || !groupsEl) return;
    hideLethalCandidateTooltip_();

    const total = lethalPlannerSelections.reduce((sum, selection) => sum + selection.value, 0);
    const expressionEl = document.getElementById('lethal-planner-expression');
    if (lethalPlannerSelections.length < 2 || !lethalPlannerSelections.some(selection => selection.stepId === lethalPlannerOrderStepId)) {
      lethalPlannerOrderStepId = null;
    }
    const usesPicker = usesLethalPlannerPicker_();
    if (usesPicker && (lethalPlannerPickerStepId === null ||
        (lethalPlannerPickerStepId > 0 && !lethalPlannerSelections.some(step => step.stepId === lethalPlannerPickerStepId)))) {
      lethalPlannerPickerStepId = 0;
    }
    if (usesPicker && lethalPlannerSelections.length < 2) lethalPlannerReordering = false;
    expressionEl.innerHTML = '';
    expressionEl.classList.toggle('is-reordering', usesPicker && lethalPlannerReordering);
    if (usesPicker && lethalPlannerSelections.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'lethal-planner__empty-card';
      empty.innerHTML = '<span aria-hidden="true">＋</span><span>下の打点を選択</span>';
      expressionEl.appendChild(empty);
    }
    if (!usesPicker && lethalPlannerSelections.length === 0) {
      const emptySlot = document.createElement('span');
      emptySlot.className = 'lethal-planner__empty-slot';
      emptySlot.setAttribute('aria-hidden', 'true');
      expressionEl.appendChild(emptySlot);
    }
    const selectedIndex = lethalPlannerSelections.findIndex(selection => selection.stepId === lethalPlannerOrderStepId);
    lethalPlannerSelections.forEach((selection, index) => {
      // 矢印と次の枠を一緒に折り返し、行頭でも実行順を示す。
      const slot = document.createElement('span');
      slot.className = 'lethal-planner__order-slot';
      if (usesPicker) slot.dataset.lethalPickerChip = 'true';
      const boundary = document.createElement('span');
      boundary.className = 'lethal-planner__order-boundary';
      boundary.dataset.lethalBoundary = String(index);
      if (index > 0 && !(usesPicker && lethalPlannerReordering)) appendLethalPlannerSeparator_(boundary);
      if (!usesPicker) appendLethalPlannerGap_(boundary, index, selectedIndex);
      slot.appendChild(boundary);
      appendLethalPlannerChip_(slot, selection, index, selection.type === 'buff');
      expressionEl.appendChild(slot);
    });
    const result = document.createElement('span');
    result.className = 'lethal-planner__result';
    result.textContent = `合計 ${total}`;
    const totalSlot = document.createElement('span');
    totalSlot.className = 'lethal-planner__order-slot lethal-planner__order-slot--total';
    const endBoundary = document.createElement('span');
    endBoundary.className = 'lethal-planner__order-boundary';
    endBoundary.dataset.lethalBoundary = String(lethalPlannerSelections.length);
    if (!usesPicker) appendLethalPlannerGap_(endBoundary, lethalPlannerSelections.length, selectedIndex);
    if (endBoundary.childElementCount > 0) {
      totalSlot.appendChild(endBoundary);
      expressionEl.appendChild(totalSlot);
    }
    ensureLethalPlannerResetButton_('lethal-planner-auto', 'lethal-planner-expression');
    ensureLethalPlannerResetButton_('post-lethal-auto', 'post-lethal-expression');
    const help = document.createElement('span');
    help.className = 'lethal-planner__order-help';
    help.setAttribute('role', 'status');
    help.setAttribute('aria-live', 'polite');
    help.textContent = selectedIndex >= 0
      ? `${selectedIndex + 1}番目を選択中。↑でその間へ挿入、別の数値枠で2つを交換します。同じ枠かEscで解除。`
      : window.matchMedia?.('(pointer: coarse)').matches
        ? '左から実行する順番です。長押しせず数値枠をタップし、↑でその間へ挿入、別の数値枠で2つを交換します。'
        : '左から実行する順番です。数値枠を選び、↑でその間へ挿入、別の数値枠で2つを交換します。PCのドラッグは挿入です。';
    if (lethalPlannerSelections.length === 0) {
      help.textContent = '下のカードを選ぶと、式に打点が入ります。';
    }
    const footer = document.createElement('div');
    footer.className = 'lethal-planner__expression-footer';
    if (usesPicker) {
      if (lethalPlannerReordering) {
        help.textContent = selectedIndex < 0 ? 'カードを選択' : '⇄ 交換　↦ 移動';
        if (selectedIndex < 0) {
          footer.appendChild(help);
        } else {
          const destinations = document.createElement('div');
          destinations.className = 'lethal-planner__reorder-destinations';
          destinations.setAttribute('role', 'group');
          destinations.setAttribute('aria-label', '移動先');
          destinations.appendChild(help);
          lethalPlannerSelections.forEach((_, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'lethal-planner__reorder';
            button.dataset.lethalMoveTo = String(index);
            button.textContent = index === 0 ? '先頭' : index === lethalPlannerSelections.length - 1 ? '末尾' : (index + 1) + '番目';
            button.setAttribute('aria-label', button.textContent + 'へ移動');
            button.disabled = index === selectedIndex;
            if (index === selectedIndex) button.textContent += '（現在）';
            else button.textContent = '↦ ' + button.textContent;
            destinations.appendChild(button);
          });
          expressionEl.prepend(destinations);
        }
      }
      const orderToggle = document.createElement('button');
      orderToggle.type = 'button';
      orderToggle.className = 'lethal-planner__reorder';
      orderToggle.dataset.lethalReorder = '';
      orderToggle.textContent = lethalPlannerReordering ? '並べ替え完了' : '並べ替え';
      orderToggle.setAttribute('aria-pressed', String(lethalPlannerReordering));
      orderToggle.disabled = lethalPlannerSelections.length < 2;
      footer.append(orderToggle, result);
      expressionEl.prepend(footer);
    } else {
      footer.append(help, result);
      expressionEl.appendChild(footer);
    }

    const isComplete = total >= LETHAL_PLANNER_TARGET;
    root.classList.toggle('is-complete', isComplete);
    root.classList.toggle('is-just-lethal', isComplete);
    root.classList.remove('is-over-lethal');

    if (usesPicker) {
      document.getElementById('lethal-planner-picker-status').textContent = '';
      renderLethalPlannerPicker_();
    }
    groupsEl.innerHTML = '';
    if (!usesPicker) renderLethalPlannerLegacyValues_(groupsEl);
    renderLethalPlannerCards_();
    window.DeckmakerLethalPost?.validate?.();
    document.dispatchEvent(new CustomEvent('lethal-planner:rendered'));
  }

  function renderLethalPlannerLegacyValues_(groupsEl) {
    let candidateCount = 0;
    for (const type of lethalPlannerTypes) {
      const candidates = [...lethalPlannerCandidates.values()]
        .filter(candidate => candidate.type === type.key)
        .sort((a, b) => a.value - b.value || a.display.localeCompare(b.display));

      for (const candidate of candidates) {
        candidateCount += 1;
        const key = candidate.key;
        const availableCards = getAvailableCardsForLethalCandidate_(candidate);
        const availableSource = getAvailableLethalPlannerSource_(candidate, availableCards);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'lethal-planner__value';
        button.dataset.lethalKey = key;
        button.disabled = availableCards.length === 0 || !availableSource;
        button.setAttribute(
          'aria-label',
          `${type.label} ${candidate.display}${availableSource ? 'を式に追加' : 'は使用可能なカード枠がありません'}`
        );

        const icon = document.createElement('span');
        icon.className = 'lethal-planner__value-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = type.icon;
        button.appendChild(icon);

        const value = document.createElement('span');
        value.className = 'lethal-planner__value-number';
        value.textContent = `${type.key === 'buff' ? '+' : ''}${candidate.display}`;
        button.appendChild(value);
        bindLethalCandidateTooltip_(button, candidate);
        groupsEl.appendChild(button);
      }
    }

    if (candidateCount === 0) {
      const empty = document.createElement('span');
      empty.className = 'lethal-planner__empty';
      empty.textContent = '候補なし';
      groupsEl.appendChild(empty);
    }

  }

  function getSelectedLethalCardGroups_() {
    const resolvedSteps = resolveSelectedLethalStepCandidates_(lethalPlannerSelections);
    const groups = new Map();
    for (const selection of lethalPlannerSelections) {
      const resolved = resolvedSteps.get(selection.stepId);
      if (!groups.has(selection.key)) {
        groups.set(selection.key, {
          key: selection.key,
          type: selection.type,
          value: selection.value,
          display: selection.display || String(selection.value),
          requiredCount: 0,
          stepIds: [],
          cardsById: new Map(),
          physicalUseKeys: new Set(),
        });
      }
      const group = groups.get(selection.key);
      const physicalUseKey = selection.isRepeat
        ? `repeat:${selection.sourceKey}:${selection.cardId}`
        : `step:${selection.stepId}`;
      if (!group.physicalUseKeys.has(physicalUseKey)) {
        group.physicalUseKeys.add(physicalUseKey);
        group.requiredCount += 1;
      }
      group.stepIds.push(selection.stepId);
      for (const card of [...(resolved?.fixedCards || []), ...(resolved?.candidateCards || [])]) {
        const cardId = normCd5(card.cd);
        if (!group.cardsById.has(cardId)) group.cardsById.set(cardId, card);
      }
    }
    return [...groups.values()].map(group => ({
      ...group,
      cards: [...group.cardsById.values()],
    }));
  }

  function getLethalPlannerDeckCount_(cardId) {
    return Number(deck[normCd5(cardId)] || 0);
  }

  function getLethalPlannerGroupCardSelections_(groupKey, create = false) {
    let selections = lethalPlannerCardSelections.get(groupKey);
    if (!selections && create) {
      selections = new Map();
      lethalPlannerCardSelections.set(groupKey, selections);
    }
    return selections;
  }

  function getLethalPlannerGroupSelectedCount_(groupKey) {
    return [...(getLethalPlannerGroupCardSelections_(groupKey)?.values() || [])]
      .reduce((total, count) => total + count, 0);
  }

  function getLethalPlannerSelectedCardCounts_() {
    const counts = new Map();
    for (const selections of lethalPlannerCardSelections.values()) {
      for (const [cardId, count] of selections) {
        counts.set(cardId, (counts.get(cardId) || 0) + count);
      }
    }
    return counts;
  }

  function getCurrentLethalPlanVariant_() {
    if (lethalPlannerSelections.length === 0) return null;
    if (lethalPlannerSelections.some(step => step.pinnedCardId)) {
      const resolved = resolveSelectedLethalStepCandidates_(lethalPlannerSelections);
      if (!lethalPlannerSelections.every(step => resolved.get(step.stepId)?.fixedCards.length === 1)) return null;
      const variant = buildPinnedLethalVariant_();
      const values = lethalPlannerSelections.map(step => step.value);
      return variant ? { values, total: values.reduce((sum, value) => sum + value, 0), variant } : null;
    }
    const groups = getSelectedLethalCardGroups_();
    sanitizeLethalPlannerCardSelections_(groups);
    autoSelectSingleLethalCandidates_(groups);
    const assignedByGroup = new Map();
    for (const group of groups) {
      const assigned = [];
      for (const [cardId, count] of getLethalPlannerGroupCardSelections_(group.key) || []) {
        for (let index = 0; index < count; index += 1) assigned.push(cardId);
      }
      if (assigned.length !== group.requiredCount) return null;
      assignedByGroup.set(group.key, assigned);
    }

    const stepIndexes = new Map(lethalPlannerSelections.map((step, index) => [step.stepId, index]));
    const steps = lethalPlannerSelections.map(selection => {
      const assignedCards = assignedByGroup.get(selection.key) || [];
      const cardId = selection.isRepeat
        ? assignedCards.find(id => id === selection.cardId) || assignedCards[0] || ''
        : assignedCards.shift() || '';
      const card = getCard(cardId);
      return {
        cardId,
        cardName: card?.name || selection.cardName || cardId,
        type: selection.type,
        value: Number(selection.value) || 0,
        display: selection.display || String(selection.value),
        sourceKind: selection.sourceKind || '',
        sourceKey: selection.sourceKey || '',
        attackValue: selection.attackValue ?? null,
        lethalBurnValue: selection.lethalBurnValue ?? null,
        isRepeat: selection.isRepeat === true,
        linkedStepIndex: stepIndexes.has(selection.linkedAttackStepId)
          ? stepIndexes.get(selection.linkedAttackStepId)
          : null,
      };
    });
    const values = lethalPlannerSelections.map(selection => Number(selection.value) || 0);
    return { values, total: values.reduce((sum, value) => sum + value, 0), variant: { steps } };
  }

  function buildLethalVariantFromAssignments_(assignedByGroup) {
    const queues = new Map(
      [...assignedByGroup].map(([key, cardIds]) => [key, [...cardIds]])
    );
    const stepIndexes = new Map(lethalPlannerSelections.map((step, index) => [step.stepId, index]));
    return {
      steps: lethalPlannerSelections.map(selection => {
        const assignedCards = queues.get(selection.key) || [];
        const cardId = selection.isRepeat
          ? assignedCards.find(id => id === selection.cardId) || assignedCards[0] || ''
          : assignedCards.shift() || '';
        const card = getCard(cardId);
        return {
          cardId,
          cardName: card?.name || selection.cardName || cardId,
          type: selection.type,
          value: Number(selection.value) || 0,
          display: selection.display || String(selection.value),
          sourceKind: selection.sourceKind || '',
          sourceKey: selection.sourceKey || '',
          attackValue: selection.attackValue ?? null,
          lethalBurnValue: selection.lethalBurnValue ?? null,
          isRepeat: selection.isRepeat === true,
          linkedStepIndex: stepIndexes.has(selection.linkedAttackStepId)
            ? stepIndexes.get(selection.linkedAttackStepId)
            : null,
        };
      }),
    };
  }

  // カード指定がある場合は、同じ打点が複数あっても個々の枠の指定を保つ。
  function buildPinnedLethalVariant_(assignedByGroup) {
    const steps = lethalPlannerSelections;
    let variant = null;
    canAssignLethalPlannerSteps_(steps, null, null, assigned => {
      if (assignedByGroup) {
        const byGroup = new Map();
        const repeatKeys = new Set();
        for (const step of steps) {
          const cardId = assigned.get(step.stepId);
          if (step.isRepeat) {
            const key = step.key + '|' + step.sourceKey + '|' + cardId;
            if (repeatKeys.has(key)) continue;
            repeatKeys.add(key);
          }
          if (!byGroup.has(step.key)) byGroup.set(step.key, []);
          byGroup.get(step.key).push(cardId);
        }
        for (const [key, ids] of assignedByGroup) {
          if ([...ids].sort().join(',') !== (byGroup.get(key) || []).sort().join(',')) return false;
        }
      }
      const indexes = new Map(steps.map((step, index) => [step.stepId, index]));
      variant = { steps: steps.map(step => {
        const cardId = assigned.get(step.stepId);
        return {
          cardId,
          cardName: getCard(cardId)?.name || step.cardName || cardId,
          type: step.type,
          value: Number(step.value) || 0,
          display: step.display || String(step.value),
          sourceKind: step.sourceKind || '',
          sourceKey: step.sourceKey || '',
          attackValue: step.attackValue ?? null,
          lethalBurnValue: step.lethalBurnValue ?? null,
          isRepeat: step.isRepeat === true,
          linkedStepIndex: indexes.get(step.linkedAttackStepId) ?? null,
        };
      }) };
      return true;
    });
    return variant;
  }

  function getLethalGroupAllocations_(group) {
    const cards = group.cards.map(card => normCd5(card.cd));
    const results = [];
    function visit(cardIndex, remaining, selected) {
      if (cardIndex >= cards.length) {
        if (remaining === 0) results.push([...selected]);
        return;
      }
      const cardId = cards[cardIndex];
      const maxCount = Math.min(remaining, getLethalPlannerDeckCount_(cardId));
      for (let count = 0; count <= maxCount; count += 1) {
        for (let index = 0; index < count; index += 1) selected.push(cardId);
        visit(cardIndex + 1, remaining - count, selected);
        selected.splice(selected.length - count, count);
      }
    }
    visit(0, group.requiredCount, []);
    return results;
  }

  function getLethalPlannerPlanCandidates_() {
    const values = lethalPlannerSelections.map(selection => Number(selection.value) || 0);
    const total = values.reduce((sum, value) => sum + value, 0);
    if (values.length === 0) return { values, total, variants: [] };
    const groups = getSelectedLethalCardGroups_();
    const allocationsByGroup = groups.map(group => ({
      key: group.key,
      allocations: getLethalGroupAllocations_(group),
    }));
    const variants = [];
    function combine(groupIndex, assignedByGroup, usedCounts) {
      if (groupIndex >= allocationsByGroup.length) {
        const variant = lethalPlannerSelections.some(step => step.pinnedCardId)
          ? buildPinnedLethalVariant_(assignedByGroup)
          : buildLethalVariantFromAssignments_(assignedByGroup);
        if (variant) variants.push(variant);
        return;
      }
      const group = allocationsByGroup[groupIndex];
      for (const allocation of group.allocations) {
        const added = new Map();
        let valid = true;
        for (const cardId of allocation) {
          added.set(cardId, (added.get(cardId) || 0) + 1);
        }
        for (const [cardId, count] of added) {
          if ((usedCounts.get(cardId) || 0) + count > getLethalPlannerDeckCount_(cardId)) {
            valid = false;
            break;
          }
        }
        if (!valid) continue;
        for (const [cardId, count] of added) usedCounts.set(cardId, (usedCounts.get(cardId) || 0) + count);
        assignedByGroup.set(group.key, allocation);
        combine(groupIndex + 1, assignedByGroup, usedCounts);
        assignedByGroup.delete(group.key);
        for (const [cardId, count] of added) {
          const next = (usedCounts.get(cardId) || 0) - count;
          if (next > 0) usedCounts.set(cardId, next);
          else usedCounts.delete(cardId);
        }
      }
    }
    combine(0, new Map(), new Map());
    return { values, total, variants };
  }

  function getLethalPlannerCardsForKey_(key) {
    const candidate = lethalPlannerCandidates.get(String(key || ''));
    if (!candidate) return [];
    let cards = getAvailableCardsForLethalCandidate_(candidate);
    if (lethalPlannerAutoFilterActive && allowedAutoLethalOptions instanceof Set) {
      const allowedCardIds = new Set([...candidate.sources.values()]
        .filter(source => allowedAutoLethalOptions.has(getLethalPlannerAutoOptionKey_(source)))
        .map(source => source.cardId));
      cards = cards.filter(card => allowedCardIds.has(card.cd));
    }
    return cards.map(card => ({
      cardId: normCd5(card.cd),
      cardName: card.name || normCd5(card.cd),
      supplement: card.supplement || '',
    }));
  }

  function getLethalPlannerComposerStatus_() {
    const total = lethalPlannerSelections.reduce(
      (sum, selection) => sum + (Number(selection.value) || 0),
      0
    );
    const groups = getSelectedLethalCardGroups_();
    sanitizeLethalPlannerCardSelections_(groups);
    autoSelectSingleLethalCandidates_(groups);
    const cardsComplete = lethalPlannerSelections.some(step => step.pinnedCardId)
      ? Boolean(getCurrentLethalPlanVariant_())
      : lethalPlannerSelections.length > 0 && groups.every(group =>
        getLethalPlannerGroupSelectedCount_(group.key) === group.requiredCount
      );
    return { total, cardsComplete };
  }

  function resetLethalPlannerComposer_() {
    lethalPlannerPickerStepId = null;
    lethalPlannerReordering = false;
    lethalPlannerDragIndex = null;
    lethalPlannerIgnoreOrderClickUntil = 0;
    lethalPlannerSelections.splice(0, lethalPlannerSelections.length);
    lethalPlannerCardSelections.clear();
    lethalPlannerAutoFilterActive = false;
    lethalPlannerStepId = 0;
    lethalPlannerOrderStepId = null;
    renderLethalPlanner_();
  }

  function canAddLethalPlannerCard_(group, cardId) {
    if (getLethalPlannerGroupSelectedCount_(group.key) >= group.requiredCount) return false;
    const selectedCounts = getLethalPlannerSelectedCardCounts_();
    return (selectedCounts.get(cardId) || 0) < getLethalPlannerDeckCount_(cardId);
  }

  function sanitizeLethalPlannerCardSelections_(groups) {
    const validGroups = new Map(groups.map(group => [group.key, group]));
    const nextSelections = new Map();
    const globalCounts = new Map();

    for (const [groupKey, selections] of lethalPlannerCardSelections) {
      const group = validGroups.get(groupKey);
      if (!group) continue;
      const validCardIds = new Set(group.cards.map(card => normCd5(card.cd)));
      const nextGroupSelections = new Map();
      let groupCount = 0;

      for (const [cardId, rawCount] of selections) {
        if (!validCardIds.has(cardId) || groupCount >= group.requiredCount) continue;
        const deckCount = getLethalPlannerDeckCount_(cardId);
        const globallyUsed = globalCounts.get(cardId) || 0;
        const allowedCount = Math.min(
          Math.max(0, Number(rawCount) || 0),
          group.requiredCount - groupCount,
          Math.max(0, deckCount - globallyUsed)
        );
        if (allowedCount <= 0) continue;
        nextGroupSelections.set(cardId, allowedCount);
        groupCount += allowedCount;
        globalCounts.set(cardId, globallyUsed + allowedCount);
      }
      if (nextGroupSelections.size > 0) nextSelections.set(groupKey, nextGroupSelections);
    }

    lethalPlannerCardSelections.clear();
    for (const [groupKey, selections] of nextSelections) {
      lethalPlannerCardSelections.set(groupKey, selections);
    }
  }

  function autoSelectSingleLethalCandidates_(groups) {
    const globalCounts = getLethalPlannerSelectedCardCounts_();
    for (const group of groups) {
      if (group.cards.length !== 1) continue;
      const cardId = normCd5(group.cards[0].cd);
      const selectedCount = getLethalPlannerGroupSelectedCount_(group.key);
      const missingCount = Math.max(0, group.requiredCount - selectedCount);
      if (missingCount === 0) continue;
      const globallyUsed = globalCounts.get(cardId) || 0;
      const availableCount = Math.max(0, getLethalPlannerDeckCount_(cardId) - globallyUsed);
      const addCount = Math.min(missingCount, availableCount);
      if (addCount === 0) continue;
      const selections = getLethalPlannerGroupCardSelections_(group.key, true);
      selections.set(cardId, (selections.get(cardId) || 0) + addCount);
      globalCounts.set(cardId, globallyUsed + addCount);
    }
  }

  function renderLethalPlannerCards_() {
    const list = document.getElementById('lethal-planner-card-list');
    if (!list) return;

    if (usesLethalPlannerPicker_()) {
      document.dispatchEvent(new CustomEvent('lethal-planner:cards-rendered'));
      return;
    }

    if (lethalPlannerSelections.length === 0) {
      list.textContent = '式に追加すると使用カードを表示します';
      document.dispatchEvent(new CustomEvent('lethal-planner:cards-rendered'));
      return;
    }

    const groups = getSelectedLethalCardGroups_();
    sanitizeLethalPlannerCardSelections_(groups);
    autoSelectSingleLethalCandidates_(groups);
    const selectedCounts = getLethalPlannerSelectedCardCounts_();
    list.innerHTML = '';
    for (const groupData of groups) {
      const candidate = lethalPlannerCandidates.get(groupData.key);
      if (!candidate) continue;
      const availableCards = groupData.cards;
      if (availableCards.length === 0) continue;

      const type = lethalPlannerTypes.find(item => item.key === groupData.type);
      const groupSelectedCount = getLethalPlannerGroupSelectedCount_(groupData.key);
      const isGroupComplete = groupSelectedCount >= groupData.requiredCount;

      const group = document.createElement('div');
      group.className = 'lethal-card-group';
      group.classList.toggle('is-complete', isGroupComplete);

      const title = document.createElement('div');
      title.className = 'lethal-card-group-title';
      const titleValue = document.createElement('span');
      titleValue.className = 'lethal-card-group-title__value';
      titleValue.textContent = `${type?.icon || ''} ${groupData.type === 'buff' ? '+' : ''}${groupData.display}`.trim();
      title.appendChild(titleValue);
      title.setAttribute(
        'aria-label',
        `${type?.label || groupData.type} ${groupData.display}`
      );
      group.appendChild(title);

      const cardList = document.createElement('div');
      cardList.className = 'lethal-card-list';
      for (const card of availableCards) {
        const cardId = normCd5(card.cd);
        const selectedCount =
          getLethalPlannerGroupCardSelections_(groupData.key)?.get(cardId) || 0;
        const deckCount = getLethalPlannerDeckCount_(cardId);
        const usedCount = selectedCounts.get(cardId) || 0;
        const remainingCount = Math.max(0, deckCount - usedCount);
        const cannotIncrement = isGroupComplete || remainingCount === 0;
        const visibleCopyCount = Math.max(1, selectedCount + (cannotIncrement ? 0 : 1));

        for (let copyIndex = 0; copyIndex < visibleCopyCount; copyIndex += 1) {
          const isSelectedCopy = copyIndex < selectedCount;
          const isUnavailable = !isSelectedCopy && remainingCount === 0;
          const item = document.createElement('span');
          item.className = 'lethal-card-mini-wrap';
          const mini = document.createElement('button');
          mini.type = 'button';
          mini.className = 'lethal-card-mini';
          mini.dataset.lethalCardGroupKey = groupData.key;
          mini.dataset.lethalCardId = cardId;
          mini.dataset.lethalCardSelected = String(isSelectedCopy);
          mini.classList.toggle('is-selected', isSelectedCopy);
          mini.classList.toggle('is-unavailable', isUnavailable);
          mini.classList.toggle('is-group-complete', isGroupComplete && !isUnavailable);
          mini.disabled = !isSelectedCopy && cannotIncrement;
          mini.setAttribute('aria-pressed', String(isSelectedCopy));
          mini.setAttribute(
            'aria-label',
            isSelectedCopy
              ? `${card.name}の選択を1枚解除する、現在${selectedCount}枚`
              : `${card.name}を1枚選択する、現在${selectedCount}枚、残り${remainingCount}枚`
          );
          mini.title = isUnavailable ? '別の打点で使用中・残り0枚' : '';

          const image = document.createElement('img');
          image.className = 'lethal-card-mini__image';
          image.src = imgSrcOf(card.cd);
          image.alt = card.name;
          image.loading = 'lazy';
          image.onerror = () => {
            if (image.dataset.fallbackApplied) return;
            image.dataset.fallbackApplied = '1';
            image.src = FALLBACK_IMG;
          };
          mini.appendChild(image);
          if (card.supplement) {
            const supplement = document.createElement('span');
            supplement.className = 'lethal-card-mini__supplement';
            supplement.textContent = card.supplement;
            mini.appendChild(supplement);
          }
          if (isSelectedCopy) {
            const check = document.createElement('span');
            check.className = 'lethal-card-mini__check';
            check.setAttribute('aria-hidden', 'true');
            check.textContent = '✓';
            mini.appendChild(check);
          }
          item.appendChild(mini);
          cardList.appendChild(item);
        }
      }

      group.appendChild(cardList);
      list.appendChild(group);
    }
    document.dispatchEvent(new CustomEvent('lethal-planner:cards-rendered'));
  }

  function buildLethalReportText_() {
    const deckLines = getDeckEntriesSorted().map(([cd, count]) => {
      const card = getCard(cd);
      return `${card?.name || cd} ×${count}`;
    });
    const expression = lethalPlannerSelections.length === 0
      ? '未選択'
      : `${lethalPlannerSelections.map(selection =>
        selection.type === 'buff'
          ? `(+${selection.value})`
          : (selection.display || String(selection.value))
      ).join(' + ')} = ${lethalPlannerSelections.reduce((sum, selection) =>
        sum + selection.value, 0)}`;
    const candidateLines = [];

    for (const group of getSelectedLethalCardGroups_()) {
      const type = lethalPlannerTypes.find(item => item.key === group.type);
      const value = `${group.type === 'buff' ? '+' : ''}${group.display}`;
      candidateLines.push(`${type?.label || group.type}${value}：`);
      if (group.cards.length === 0) {
        candidateLines.push('候補なし');
      } else {
        candidateLines.push(...group.cards.map(card => `- ${card.name}`));
      }
      candidateLines.push('');
    }

    if (candidateLines.length === 0) candidateLines.push('未選択');

    return [
      '■ デッキリスト',
      ...(deckLines.length > 0 ? deckLines : ['カードなし']),
      '',
      '■ 現在のリーサル式',
      expression,
      '',
      '■ 候補カード',
      ...candidateLines,
    ].join('\n').trimEnd();
  }

  function ensureLethalReportDialog_() {
    if (lethalReportDialog?.isConnected) return lethalReportDialog;
    const dialog = document.createElement('dialog');
    dialog.className = 'lethal-report-dialog';
    dialog.setAttribute('aria-labelledby', 'lethal-report-title');
    dialog.setAttribute('aria-describedby', 'lethal-report-description');
    dialog.innerHTML = `
      <header class="lethal-report-dialog__header">
        <h3 id="lethal-report-title">リーサルがおかしい場合</h3>
        <form method="dialog"><button type="submit" class="lethal-planner__beta-button"
          aria-label="閉じる">×</button></form>
      </header>
      <p id="lethal-report-description">コピーした情報をフォームに貼り付け</p>
      <div class="lethal-report-dialog__actions">
        <button type="button" class="lethal-planner__beta-button" data-lethal-report-copy autofocus>情報をコピー</button>
        <a class="lethal-planner__beta-button" data-lethal-report-form target="_blank" rel="noopener noreferrer">フォームを開く</a>
      </div>
      <p class="lethal-planner__copy-status" data-lethal-copy-status role="status"></p>
      <textarea class="lethal-report-dialog__text" aria-label="報告用の情報" readonly hidden></textarea>
    `;
    const text = dialog.querySelector('textarea');
    const status = dialog.querySelector('[data-lethal-copy-status]');
    const copy = dialog.querySelector('[data-lethal-report-copy]');
    dialog.querySelector('[data-lethal-report-form]').href = LETHAL_REPORT_FORM_URL;
    copy.addEventListener('click', async () => {
      const report = text.value;
      let copied = false;
      try {
        await navigator.clipboard.writeText(report);
        copied = true;
      } catch (_) {
        if (!dialog.open || text.value !== report) return;
        text.hidden = false;
        text.focus();
        text.select();
        text.setSelectionRange(0, report.length);
        try { copied = document.execCommand('copy'); } catch (_) {}
      }
      if (!dialog.open || text.value !== report) return;
      status.textContent = copied ? 'コピーしました。'
        : '下の情報を手動でコピーしてください。';
      status.classList.toggle('is-error', !copied);
      if (copied && !text.hidden) {
        text.hidden = true;
        copy.focus();
      }
    });
    dialog.addEventListener('close', () => {
      if (!dialog.open) text.value = '';
    });
    document.body.appendChild(dialog);
    lethalReportDialog = dialog;
    return dialog;
  }

  function openLethalReport_() {
    const dialog = ensureLethalReportDialog_();
    if (dialog.open) return;
    const text = dialog.querySelector('textarea');
    text.value = buildLethalReportText_();
    text.hidden = true;
    const status = dialog.querySelector('[data-lethal-copy-status]');
    status.textContent = '';
    status.classList.remove('is-error');
    dialog.showModal();
  }

  // 選択オブジェクトをそのまま移動し、stepIdとバフの参照を維持する。
  function moveLethalPlannerSelection_(from, target, mode = 'insert') {
    if (!Number.isInteger(from) || !Number.isInteger(target) || from < 0 || target < 0 || from >= lethalPlannerSelections.length || target >= lethalPlannerSelections.length) return;
    lethalPlannerAutoFilterActive = false;
    // 選択オブジェクトごと並べ替え、stepIdによるバフの参照を維持する。
    if (mode === 'swap') {
      [lethalPlannerSelections[from], lethalPlannerSelections[target]] = [lethalPlannerSelections[target], lethalPlannerSelections[from]];
    } else {
      const [selection] = lethalPlannerSelections.splice(from, 1);
      lethalPlannerSelections.splice(target, 0, selection);
    }
    lethalPlannerCardSelections.clear();
  }

  function focusLethalPlannerOrder_(expressionId, index) {
    document.getElementById(expressionId)?.querySelector(`.lethal-planner__term-order[data-lethal-selection-index="${index}"]`)?.focus({ preventScroll: true });
  }

  function bindLethalPlannerEvents_() {
    if (lethalPlannerEventsBound) return;
    const root = document.getElementById('lethal-planner');
    if (!root) return;

    // 打点計算タブの案内は、マリガンと同じダイアログ形式で表示。
    const help = document.getElementById('lethal-help');
    document.getElementById('lethal-help-btn')?.addEventListener('click', () => {
      if (help && !help.open) help.showModal();
    });

    root.addEventListener('click', (event) => {
      const pick = event.target.closest('[data-lethal-pick]');
      if (pick) {
        if (!pick.disabled) applyLethalPlannerPick_(pick.dataset.lethalPick, pick.dataset.lethalPickCard);
        return;
      }
      const move = event.target.closest('[data-lethal-move-to]');
      if (move && lethalPlannerReordering && !move.disabled) {
        const from = lethalPlannerSelections.findIndex(item => item.stepId === lethalPlannerOrderStepId);
        const target = Number(move.dataset.lethalMoveTo);
        moveLethalPlannerSelection_(from, target);
        lethalPlannerOrderStepId = null;
        renderLethalPlanner_();
        focusLethalPlannerOrder_('lethal-planner-expression', target);
        return;
      }
      const toggle = event.target.closest('[data-lethal-add], [data-lethal-edit], [data-lethal-picker-close], [data-lethal-reorder]');
      if (toggle) {
        const previous = lethalPlannerPickerStepId;
        if (toggle.matches('[data-lethal-reorder]')) {
          lethalPlannerReordering = !lethalPlannerReordering;
          lethalPlannerOrderStepId = null;
          lethalPlannerPickerStepId = 0;
          renderLethalPlanner_();
          root.querySelector('[data-lethal-reorder]')?.focus({ preventScroll: true });
          return;
        }
        const target = toggle.matches('[data-lethal-picker-close]') ? 0 : Number(toggle.dataset.lethalEdit || 0);
        lethalPlannerPickerStepId = previous === target ? 0 : target;
        renderLethalPlanner_();
        const focusTarget = lethalPlannerPickerStepId === 0 && previous > 0
          ? '[data-lethal-edit="' + previous + '"]'
          : '#lethal-planner-picker-columns button:not(:disabled)';
        (root.querySelector(focusTarget) || root.querySelector('[data-lethal-reorder]'))?.focus({ preventScroll: true });
        return;
      }
      const candidateCardButton = event.target.closest('[data-lethal-card-group-key]');
      if (candidateCardButton) {
        const groupKey = candidateCardButton.dataset.lethalCardGroupKey;
        const cardId = normCd5(candidateCardButton.dataset.lethalCardId);
        const group = getSelectedLethalCardGroups_().find(item => item.key === groupKey);
        if (!group || !cardId) return;
        const isSelectedCopy = candidateCardButton.dataset.lethalCardSelected === 'true';
        if (isSelectedCopy) {
          const groupSelections = getLethalPlannerGroupCardSelections_(groupKey);
          const selectedCount = groupSelections?.get(cardId) || 0;
          if (selectedCount <= 1) groupSelections?.delete(cardId);
          else groupSelections.set(cardId, selectedCount - 1);
          if (groupSelections?.size === 0) lethalPlannerCardSelections.delete(groupKey);
        } else if (canAddLethalPlannerCard_(group, cardId)) {
          const groupSelections = getLethalPlannerGroupCardSelections_(groupKey, true);
          groupSelections.set(cardId, (groupSelections.get(cardId) || 0) + 1);
        }
        renderLethalPlannerCards_();
        return;
      }

      const autoButton = event.target.closest('#lethal-planner-auto');
      if (autoButton) {
        openLethalAutoFilterModal_(autoButton);
        return;
      }

      const removeButton = event.target.closest('.lethal-planner__term-remove');
      if (removeButton) {
        const selectionIndex = Number(removeButton.dataset.lethalSelectionIndex);
        if (Number.isInteger(selectionIndex) && lethalPlannerSelections[selectionIndex]) {
          lethalPlannerAutoFilterActive = false;
          const [removedSelection] = lethalPlannerSelections.splice(selectionIndex, 1);
          if (removedSelection.sourceKind === 'lethalBuff') {
            unlockLinkedLethalPlannerAttack_(removedSelection.linkedAttackStepId);
          }
          removeOrphanedLethalPlannerBuffs_();
          lethalPlannerCardSelections.clear();
          renderLethalPlanner_();
        }
        return;
      }

      const valueButton = event.target.closest('.lethal-planner__value');
      if (valueButton && !usesLethalPlannerPicker_()) {
        lethalPlannerAutoFilterActive = false;
        const candidate = lethalPlannerCandidates.get(valueButton.dataset.lethalKey);
        const source = getAvailableLethalPlannerSource_(candidate);
        if (!candidate || !source) return;
        const selection = {
          stepId: ++lethalPlannerStepId,
          key: valueButton.dataset.lethalKey,
          type: candidate.type,
          value: candidate.value,
          display: source.display || candidate.display || String(candidate.value),
          attackValue: source.attackValue ?? null,
          lethalBurnValue: source.lethalBurnValue ?? null,
          cardId: source.cardId,
          cardName: source.cardName,
          sourceKey: source.sourceKey,
          sourceKind: source.sourceKind,
          isRepeat: source.isRepeat,
        };

        if (source.sourceKind === 'attack') {
          selection.candidateSources = [...candidate.sources.values()]
            .filter(candidateSource => candidateSource.sourceKind === 'attack')
            .map(candidateSource => ({
              cardId: candidateSource.cardId,
              cardName: candidateSource.cardName,
              sourceKey: candidateSource.sourceKey,
              count: candidateSource.count,
              isRepeat: candidateSource.isRepeat,
            }));
          selection.locked = false;
        } else if (source.sourceKind === 'lethalBuff') {
          const attackAssignment = findLethalPlannerAttackAssignment_(source);
          if (!attackAssignment) return;
          attackAssignment.selection.cardId = attackAssignment.candidateSource.cardId;
          attackAssignment.selection.cardName = attackAssignment.candidateSource.cardName;
          attackAssignment.selection.sourceKey = attackAssignment.candidateSource.sourceKey;
          attackAssignment.selection.isRepeat = attackAssignment.candidateSource.isRepeat;
          attackAssignment.selection.locked = true;
          selection.linkedAttackStepId = attackAssignment.selection.stepId;
        }

        lethalPlannerSelections.push(selection);
        lethalPlannerCardSelections.clear();
        renderLethalPlanner_();
      }
    });

    // 分析画面と投稿画面で同じ打点の並べ替え処理を使う。
    [root, document.getElementById('post-lethal-expression')].filter(Boolean).forEach(root => {
      let touchGesture = null;
      const isPickerRoot = usesLethalPlannerPicker_();
      root.addEventListener('pointerdown', event => {
        if (isPickerRoot && !lethalPlannerReordering) return;
        const button = event.target.closest('.lethal-planner__term-order, .lethal-planner__order-gap');
        if (!button) return;
        const chip = button.closest('.lethal-planner__term');
        if (chip && !isPickerRoot) chip.draggable = event.pointerType === 'mouse';
        if (event.pointerType !== 'touch') return;
        lethalPlannerIgnoreOrderClickUntil = 0;
        touchGesture = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
      }, { passive: true });
      root.addEventListener('pointermove', event => {
        if (!touchGesture || touchGesture.id !== event.pointerId) return;
        if (Math.hypot(event.clientX - touchGesture.x, event.clientY - touchGesture.y) > 10) touchGesture.moved = true;
      }, { passive: true });
      const finishTouch = event => {
        if (!touchGesture || touchGesture.id !== event.pointerId) return;
        if (touchGesture.moved || event.type === 'pointercancel') lethalPlannerIgnoreOrderClickUntil = performance.now() + 500;
        touchGesture = null;
      };
      root.addEventListener('pointerup', finishTouch, { passive: true });
      root.addEventListener('pointercancel', finishTouch, { passive: true });
      // 並べ替え枠だけに適用し、入力欄や本文の選択・コピーは維持する。
      for (const type of ['selectstart', 'contextmenu']) root.addEventListener(type, event => {
        if (event.target.closest('.lethal-planner__term-order, .lethal-planner__order-gap')) event.preventDefault();
      });
      root.addEventListener('click', (event) => {
        if (isPickerRoot && (!lethalPlannerReordering || event.target.closest('[data-lethal-edit]'))) return;
        const gapButton = event.target.closest('.lethal-planner__order-gap');
        if (gapButton) {
          event.preventDefault();
          event.stopPropagation();
          if (event.detail !== 0 && performance.now() < lethalPlannerIgnoreOrderClickUntil) return;
          const from = lethalPlannerSelections.findIndex(item => item.stepId === lethalPlannerOrderStepId);
          const gap = Number(gapButton.dataset.lethalGap);
          if (from < 0 || !Number.isInteger(gap) || gap < 0 || gap > lethalPlannerSelections.length || gap === from || gap === from + 1) return;
          const target = gap > from ? gap - 1 : gap;
          const expressionId = gapButton.closest('.lethal-planner__expression')?.id || 'lethal-planner-expression';
          moveLethalPlannerSelection_(from, target);
          lethalPlannerOrderStepId = null;
          renderLethalPlanner_();
          focusLethalPlannerOrder_(expressionId, target);
          return;
        }
        const button = event.target.closest('.lethal-planner__term-order');
        if (!button || button.disabled) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.detail !== 0 && performance.now() < lethalPlannerIgnoreOrderClickUntil) return;
        const target = Number(button.dataset.lethalSelectionIndex);
        const selection = lethalPlannerSelections[target];
        if (!selection) return;
        const expressionId = button.closest('.lethal-planner__expression')?.id || 'lethal-planner-expression';
        const from = lethalPlannerSelections.findIndex(item => item.stepId === lethalPlannerOrderStepId);
        if (isPickerRoot) {
          if (from < 0) {
            lethalPlannerOrderStepId = selection.stepId;
          } else {
            // 2枚目のカードを押した場合は交換、位置ボタンは従来どおり挿入する。
            if (from !== target) moveLethalPlannerSelection_(from, target, 'swap');
            lethalPlannerOrderStepId = null;
          }
          renderLethalPlanner_();
          focusLethalPlannerOrder_(expressionId, target);
          return;
        }
        if (from < 0) {
          lethalPlannerOrderStepId = selection.stepId;
        } else {
          if (from !== target) moveLethalPlannerSelection_(from, target, 'swap');
          lethalPlannerOrderStepId = null;
        }
        renderLethalPlanner_();
        focusLethalPlannerOrder_(expressionId, target);
      });
      root.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && isPickerRoot && lethalPlannerPickerStepId > 0) {
          event.preventDefault();
          event.stopPropagation();
          document.getElementById('lethal-planner-picker')?.querySelector('[data-lethal-picker-close]')?.click();
          return;
        }
        if (event.key !== 'Escape' || lethalPlannerOrderStepId === null) return;
        event.preventDefault();
        event.stopPropagation();
        const expressionId = event.target.closest('.lethal-planner__expression')?.id || 'lethal-planner-expression';
        const index = lethalPlannerSelections.findIndex(item => item.stepId === lethalPlannerOrderStepId);
        lethalPlannerOrderStepId = null;
        renderLethalPlanner_();
        focusLethalPlannerOrder_(expressionId, index);
      });
      root.addEventListener('dragstart', (event) => {
        if (isPickerRoot) { event.preventDefault(); return; }
        if (event.target.closest('.lethal-planner__term-remove, .lethal-planner__order-gap') || window.matchMedia?.('(pointer: coarse)').matches || touchGesture) { event.preventDefault(); return; }
        lethalPlannerOrderStepId = null;
        lethalPlannerIgnoreOrderClickUntil = performance.now() + 250;
        const chip = event.target.closest('.lethal-planner__term');
        if (!chip) return;
        lethalPlannerDragIndex = Number(chip.dataset.lethalSelectionIndex);
        chip.classList.add('is-dragging');
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', chip.dataset.lethalSelectionIndex);
      });

      root.addEventListener('dragover', (event) => {
        const chip = event.target.closest('.lethal-planner__term');
        if (!chip || lethalPlannerDragIndex === null) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        root.querySelectorAll('.lethal-planner__term.is-drag-over')
          .forEach(item => item.classList.remove('is-drag-over'));
        chip.classList.add('is-drag-over');
      });

      root.addEventListener('drop', (event) => {
        const chip = event.target.closest('.lethal-planner__term');
        if (!chip || lethalPlannerDragIndex === null) return;
        event.preventDefault();
        const dropIndex = Number(chip.dataset.lethalSelectionIndex);
        if (Number.isInteger(dropIndex) && dropIndex !== lethalPlannerDragIndex) {
          moveLethalPlannerSelection_(lethalPlannerDragIndex, dropIndex);
        }
        lethalPlannerDragIndex = null;
        renderLethalPlanner_();
      });

      root.addEventListener('dragend', () => {
        lethalPlannerIgnoreOrderClickUntil = performance.now() + 250;
        lethalPlannerOrderStepId = null;
        lethalPlannerDragIndex = null;
        renderLethalPlanner_();
        root.querySelectorAll('.lethal-planner__term.is-dragging, .lethal-planner__term.is-drag-over')
          .forEach(item => item.classList.remove('is-dragging', 'is-drag-over'));
      });
    });
    window.addEventListener('scroll', hideLethalCandidateTooltip_, true);
    window.addEventListener('resize', hideLethalCandidateTooltip_);
    document.addEventListener('click', event => {
      if (event.target.closest('[data-lethal-report]')) openLethalReport_();
    });
    lethalPlannerEventsBound = true;
  }

  function updateLethalPlanner_() {
    lethalPlannerPickerStepId = null;
    lethalPlannerReordering = false;
    lethalPlannerSelections.length = 0;
    lethalPlannerCardSelections.clear();
    lethalPlannerStepId = 0;
    lethalPlannerOrderStepId = null;
    if (lethalAutoFilterModal && !lethalAutoFilterModal.hidden) closeLethalAutoFilterModal_();
    allowedAutoLethalOptions = null;
    allowedAutoLethalRepeatCounts = new Map();
    allowedAutoLethalCardCopyLimits = new Map();
    lethalPlannerAutoFilterActive = false;
    lethalPlannerCandidates = buildLethalPlannerCandidates_();
    bindLethalPlannerEvents_();
    renderLethalPlanner_();
  }


  window.getCurrentLethalPlanVariant = getCurrentLethalPlanVariant_;
  window.getLethalPlannerComposerStatus = getLethalPlannerComposerStatus_;
  window.getLethalPlannerPlanCandidates = getLethalPlannerPlanCandidates_;
  window.loadLethalPlannerPlanForEditing = loadLethalPlannerPlanForEditing_;
  window.getLethalPlannerCardsForKey = getLethalPlannerCardsForKey_;
  window.resetLethalPlannerComposer = resetLethalPlannerComposer_;
    return { update: updateLethalPlanner_ };
  };
})();
