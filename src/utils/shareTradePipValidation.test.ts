import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import {
  getShareTradeProfitSettings,
  getShareTradeNearTpSettings,
  runShareTradeIfPipSettingsValid,
  validateShareTradePipSettings,
} from './shareTradePipValidation';

test('Share Trade pip settings accept inclusive rule limits', () => {
  assert.equal(
    validateShareTradePipSettings({
      autoProfitPips: 10_000,
      autoNearTpBufferPips: 5_000,
    }),
    null
  );
  assert.equal(validateShareTradePipSettings({}), null);
});

test('Share Trade pip settings reject values above the rule limits', () => {
  assert.equal(
    validateShareTradePipSettings({ autoProfitPips: 10_000.1 })?.field,
    'autoProfitPips'
  );
  assert.equal(
    validateShareTradePipSettings({ autoNearTpBufferPips: 5_000.1 })?.field,
    'autoNearTpBufferPips'
  );
});

test('Running in Profit rejects a value that rounds to zero', () => {
  const result = getShareTradeProfitSettings({
    enabled: true,
    autoProfitPips: 0.04,
  });

  assert.equal(result.valid, false);
  if (result.valid === false) {
    assert.equal(result.error.field, 'autoProfitPips');
    assert.match(result.error.message, /at least 0\.1 pips/);
  }
});

test('Running in Profit accepts 0.05 pips as a 0.1 pip milestone', () => {
  assert.deepEqual(
    getShareTradeProfitSettings({
      enabled: true,
      autoProfitPips: 0.05,
    }),
    { valid: true, autoProfitPips: 0.1 }
  );
});

test('Running in Profit accepts the 10,000 pip maximum', () => {
  assert.deepEqual(
    getShareTradeProfitSettings({
      enabled: true,
      autoProfitPips: 10_000,
    }),
    { valid: true, autoProfitPips: 10_000 }
  );
});

test('Running in Profit rejects values above the 10,000 pip maximum before rounding', () => {
  for (const autoProfitPips of [10_000.04, 10_000.05, 10_000.1]) {
    const result = getShareTradeProfitSettings({
      enabled: true,
      autoProfitPips,
    });

    assert.equal(result.valid, false);
    if (result.valid === false) {
      assert.equal(result.error.field, 'autoProfitPips');
    }
  }
});

test('disabled Running in Profit ignores stale invalid input and omits the milestone', () => {
  assert.deepEqual(
    getShareTradeProfitSettings({
      enabled: false,
      autoProfitPips: Number.NaN,
    }),
    { valid: true }
  );
});

test('ShareTradeModal submits only the validated rounded profit milestone', () => {
  const modalPath = fileURLToPath(new URL('../components/ShareTradeModal.tsx', import.meta.url));
  const sourceFile = ts.createSourceFile(
    modalPath,
    readFileSync(modalPath, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  let profitSettingsDeclaration: ts.VariableDeclaration | undefined;
  let cleanProfitPipsDeclaration: ts.VariableDeclaration | undefined;
  let sharePayload: ts.ObjectLiteralExpression | undefined;

  const findWiring = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      if (node.name.text === 'profitSettings') {
        profitSettingsDeclaration = node;
      } else if (node.name.text === 'cleanProfitPips') {
        cleanProfitPipsDeclaration = node;
      }
    }

    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'onShare' &&
      node.arguments[0] &&
      ts.isObjectLiteralExpression(node.arguments[0])
    ) {
      sharePayload = node.arguments[0];
    }
    ts.forEachChild(node, findWiring);
  };
  findWiring(sourceFile);

  assert.ok(
    profitSettingsDeclaration?.initializer &&
      ts.isCallExpression(profitSettingsDeclaration.initializer) &&
      ts.isIdentifier(profitSettingsDeclaration.initializer.expression) &&
      profitSettingsDeclaration.initializer.expression.text ===
        'getShareTradeProfitSettings'
  );
  assert.ok(
    cleanProfitPipsDeclaration?.initializer &&
      cleanProfitPipsDeclaration.initializer.getText(sourceFile) ===
        'profitSettings.autoProfitPips'
  );
  assert.ok(sharePayload);
  assert.ok(
    sharePayload.properties.some(
      (property) =>
        ts.isSpreadAssignment(property) &&
        property.expression
          .getText(sourceFile)
          .includes('cleanProfitPips !== undefined')
    )
  );
});

test('ShareTradeModal pip fields allow fractions and skip native validation when disabled', () => {
  const modalPath = fileURLToPath(new URL('../components/ShareTradeModal.tsx', import.meta.url));
  const sourceFile = ts.createSourceFile(
    modalPath,
    readFileSync(modalPath, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const inputs = new Map<string, ts.JsxSelfClosingElement>();
  let submitHandler: ts.JsxAttribute | undefined;

  const findFormInputs = (node: ts.Node) => {
    if (
      ts.isJsxOpeningElement(node) &&
      node.tagName.getText(sourceFile) === 'form'
    ) {
      submitHandler = node.attributes.properties.find(
        (property): property is ts.JsxAttribute =>
          ts.isJsxAttribute(property) &&
          ts.isIdentifier(property.name) &&
          property.name.text === 'onSubmit'
      );
    }

    if (
      ts.isJsxSelfClosingElement(node) &&
      node.tagName.getText(sourceFile) === 'input'
    ) {
      const ariaLabel = node.attributes.properties.find(
        (property): property is ts.JsxAttribute =>
          ts.isJsxAttribute(property) &&
          ts.isIdentifier(property.name) &&
          property.name.text === 'aria-label'
      );
      if (ariaLabel?.initializer && ts.isStringLiteral(ariaLabel.initializer)) {
        inputs.set(ariaLabel.initializer.text, node);
      }
    }

    ts.forEachChild(node, findFormInputs);
  };
  findFormInputs(sourceFile);

  assert.equal(submitHandler?.initializer?.getText(sourceFile), '{handleSubmit}');
  for (const label of [
    'Running in profit pip milestone',
    'Near TP pip buffer',
  ]) {
    const input = inputs.get(label);
    assert.ok(input, `${label} input must exist`);
    const step = input.attributes.properties.find(
      (property): property is ts.JsxAttribute =>
        ts.isJsxAttribute(property) &&
        ts.isIdentifier(property.name) &&
        property.name.text === 'step'
    );
    const minimum = input.attributes.properties.some(
      (property) =>
        ts.isJsxAttribute(property) &&
        ts.isIdentifier(property.name) &&
        property.name.text === 'min'
    );
    assert.equal(step?.initializer?.getText(sourceFile), '"any"');
    assert.equal(minimum, false);
  }

  const profitDisabled = inputs
    .get('Running in profit pip milestone')
    ?.attributes.properties.find(
      (property): property is ts.JsxAttribute =>
        ts.isJsxAttribute(property) &&
        ts.isIdentifier(property.name) &&
        property.name.text === 'disabled'
    );
  assert.equal(
    profitDisabled?.initializer?.getText(sourceFile),
    '{!autoProfitAlertEnabled}'
  );

  const nearTpDisabled = inputs
    .get('Near TP pip buffer')
    ?.attributes.properties.find(
      (property): property is ts.JsxAttribute =>
        ts.isJsxAttribute(property) &&
        ts.isIdentifier(property.name) &&
        property.name.text === 'disabled'
    );
  assert.ok(nearTpDisabled?.initializer);
  const nearTpDisabledExpression = nearTpDisabled.initializer
    .getText(sourceFile)
    .replace(/\s+/g, '');
  assert.match(nearTpDisabledExpression, /autoNearTp1Enabled&&Boolean\(tp1\.trim\(\)\)/);
  assert.match(nearTpDisabledExpression, /autoNearTp2Enabled&&Boolean\(tp2\.trim\(\)\)/);
});

test('Share Trade pip settings reject zero, negative, non-finite, and malformed values', () => {
  const invalidValues: unknown[] = [
    0,
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    'not-a-number',
    null,
  ];

  for (const value of invalidValues) {
    assert.equal(
      validateShareTradePipSettings({ autoProfitPips: value })?.field,
      'autoProfitPips'
    );
    assert.equal(
      validateShareTradePipSettings({ autoNearTpBufferPips: value })?.field,
      'autoNearTpBufferPips'
    );
  }
});

test('disabled near-TP alerts omit invalid stale buffer values', () => {
  const result = getShareTradeNearTpSettings({
    tp1: '4380',
    tp2: '4400',
    autoNearTp1Enabled: false,
    autoNearTp2Enabled: false,
    autoNearTpBufferPips: 5_000.1,
  });

  assert.deepEqual(result, {
    valid: true,
    autoNearTp1Enabled: false,
    autoNearTp2Enabled: false,
  });
});

test('near-TP toggle without its matching target does not validate or include buffer', () => {
  const result = getShareTradeNearTpSettings({
    tp1: ' ',
    tp2: '4400',
    autoNearTp1Enabled: true,
    autoNearTp2Enabled: false,
    autoNearTpBufferPips: Number.NaN,
  });

  assert.deepEqual(result, {
    valid: true,
    autoNearTp1Enabled: false,
    autoNearTp2Enabled: false,
  });
});

test('effective near-TP alert rejects an invalid buffer', () => {
  const result = getShareTradeNearTpSettings({
    tp1: '4380',
    autoNearTp1Enabled: true,
    autoNearTp2Enabled: false,
    autoNearTpBufferPips: 5_000.1,
  });

  assert.equal(result.valid, false);
  if (!result.valid) {
    assert.equal(result.error.field, 'autoNearTpBufferPips');
  }
});

test('effective near-TP alert includes a valid buffer', () => {
  const result = getShareTradeNearTpSettings({
    tp1: '4380',
    autoNearTp1Enabled: true,
    autoNearTp2Enabled: false,
    autoNearTpBufferPips: 8.25,
  });

  assert.deepEqual(result, {
    valid: true,
    autoNearTp1Enabled: true,
    autoNearTp2Enabled: false,
    autoNearTpBufferPips: 8.3,
  });
});

test('effective near-TP alert rejects a buffer that rounds to zero', () => {
  const result = getShareTradeNearTpSettings({
    tp1: '4380',
    autoNearTp1Enabled: true,
    autoNearTp2Enabled: false,
    autoNearTpBufferPips: 0.04,
  });

  assert.equal(result.valid, false);
  if (result.valid === false) {
    assert.equal(result.error.field, 'autoNearTpBufferPips');
    assert.match(result.error.message, /at least 0\.1 pips/);
  }
});

test('effective near-TP alert accepts 0.05 pips as a 0.1 pip buffer', () => {
  const result = getShareTradeNearTpSettings({
    tp1: '4380',
    autoNearTp1Enabled: true,
    autoNearTp2Enabled: false,
    autoNearTpBufferPips: 0.05,
  });

  assert.deepEqual(result, {
    valid: true,
    autoNearTp1Enabled: true,
    autoNearTp2Enabled: false,
    autoNearTpBufferPips: 0.1,
  });
});

test('invalid Share Trade pip settings skip Firestore writes and Telegram dispatch', async () => {
  const invalidSettings = [
    { autoProfitPips: 10_000.1 },
    { autoNearTpBufferPips: 5_000.1 },
  ];

  for (const settings of invalidSettings) {
    let firestoreBatchCreates = 0;
    let firestoreWrites = 0;
    let telegramDispatches = 0;
    let validationErrors = 0;

    await runShareTradeIfPipSettingsValid(
      settings,
      () => {
        validationErrors += 1;
      },
      async () => {
        firestoreBatchCreates += 1;
        firestoreWrites += 1;
        telegramDispatches += 1;
      }
    );

    assert.equal(validationErrors, 1);
    assert.equal(firestoreBatchCreates, 0);
    assert.equal(firestoreWrites, 0);
    assert.equal(telegramDispatches, 0);
  }
});

test('valid Share Trade pip settings allow publication', async () => {
  let publishCalls = 0;
  let validationErrors = 0;

  await runShareTradeIfPipSettingsValid(
    { autoProfitPips: 10_000, autoNearTpBufferPips: 5_000 },
    () => {
      validationErrors += 1;
    },
    async () => {
      publishCalls += 1;
    }
  );

  assert.equal(publishCalls, 1);
  assert.equal(validationErrors, 0);
});

test('disabled Running in Profit alert ignores a stale invalid pip value', async () => {
  const autoProfitAlertEnabled = false;
  const staleAutoProfitPips = 10_000.1;
  let publishCalls = 0;
  let validationErrors = 0;

  await runShareTradeIfPipSettingsValid(
    {
      autoProfitPips: autoProfitAlertEnabled
        ? staleAutoProfitPips
        : undefined,
    },
    () => {
      validationErrors += 1;
    },
    async () => {
      publishCalls += 1;
    }
  );

  assert.equal(publishCalls, 1);
  assert.equal(validationErrors, 0);
});

test('handleShareTrade keeps Firestore and Telegram effects inside its validated callback', () => {
  const appPath = fileURLToPath(new URL('../App.tsx', import.meta.url));
  const appSource = readFileSync(appPath, 'utf8');
  const sourceFile = ts.createSourceFile(
    appPath,
    appSource,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  let handler: ts.ArrowFunction | undefined;

  const findHandler = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'handleShareTrade' &&
      node.initializer &&
      ts.isArrowFunction(node.initializer)
    ) {
      handler = node.initializer;
    }
    ts.forEachChild(node, findHandler);
  };
  findHandler(sourceFile);
  assert.ok(handler, 'handleShareTrade must exist');

  const validationCalls: ts.CallExpression[] = [];
  const effectCalls: ts.CallExpression[] = [];
  let validProfitPipsDeclaration: ts.VariableDeclaration | undefined;
  let autoFlagsPayloadDeclaration: ts.VariableDeclaration | undefined;
  const findCalls = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'validProfitPips'
    ) {
      validProfitPipsDeclaration = node;
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'autoFlagsPayload'
    ) {
      autoFlagsPayloadDeclaration = node;
    }
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      if (
        ts.isIdentifier(expression) &&
        expression.text === 'runShareTradeIfPipSettingsValid'
      ) {
        validationCalls.push(node);
      }

      if (
        (ts.isIdentifier(expression) &&
          (expression.text === 'writeBatch' ||
            expression.text === 'handleBroadcastTradeAlert')) ||
        (ts.isPropertyAccessExpression(expression) &&
          ts.isIdentifier(expression.expression) &&
          expression.expression.text === 'batch' &&
          (expression.name.text === 'set' ||
            expression.name.text === 'commit'))
      ) {
        effectCalls.push(node);
      }
    }
    ts.forEachChild(node, findCalls);
  };
  findCalls(handler);

  assert.equal(validationCalls.length, 1);
  const publishCallback = validationCalls[0].arguments[2];
  assert.ok(
    publishCallback && ts.isArrowFunction(publishCallback),
    'Share Trade publication must use the validation callback'
  );
  assert.ok(effectCalls.length > 0);

  const validationSettings = validationCalls[0].arguments[0];
  assert.ok(
    validationSettings && ts.isObjectLiteralExpression(validationSettings)
  );
  const autoProfitProperty = validationSettings.properties.find(
    (property): property is ts.PropertyAssignment =>
      ts.isPropertyAssignment(property) &&
      ts.isIdentifier(property.name) &&
      property.name.text === 'autoProfitPips'
  );
  assert.ok(
    autoProfitProperty &&
      ts.isConditionalExpression(autoProfitProperty.initializer)
  );
  assert.equal(
    autoProfitProperty.initializer.condition.getText(sourceFile),
    'draft.autoProfitAlertEnabled'
  );
  assert.equal(
    autoProfitProperty.initializer.whenTrue.getText(sourceFile),
    'draft.autoProfitPips'
  );
  assert.equal(
    autoProfitProperty.initializer.whenFalse.getText(sourceFile),
    'undefined'
  );

  assert.ok(
    validProfitPipsDeclaration?.initializer &&
      ts.isConditionalExpression(validProfitPipsDeclaration.initializer)
  );
  assert.match(
    validProfitPipsDeclaration.initializer.condition.getText(sourceFile),
    /draft\.autoProfitAlertEnabled/
  );
  assert.equal(
    validProfitPipsDeclaration.initializer.whenTrue.getText(sourceFile),
    'draft.autoProfitPips'
  );
  assert.equal(
    validProfitPipsDeclaration.initializer.whenFalse.getText(sourceFile),
    'undefined'
  );

  assert.ok(
    autoFlagsPayloadDeclaration?.initializer &&
      ts.isObjectLiteralExpression(autoFlagsPayloadDeclaration.initializer)
  );
  const optionalProfitSpread = autoFlagsPayloadDeclaration.initializer.properties.find(
    (property): property is ts.SpreadAssignment =>
      ts.isSpreadAssignment(property) &&
      property.expression
        .getText(sourceFile)
        .includes('validProfitPips !== undefined')
  );
  assert.ok(optionalProfitSpread);
  let optionalProfitExpression = optionalProfitSpread.expression;
  while (ts.isParenthesizedExpression(optionalProfitExpression)) {
    optionalProfitExpression = optionalProfitExpression.expression;
  }
  assert.ok(ts.isConditionalExpression(optionalProfitExpression));
  assert.equal(
    optionalProfitExpression.condition.getText(sourceFile),
    'validProfitPips !== undefined'
  );

  const batchCommitCall = effectCalls.find(
    (call) =>
      ts.isPropertyAccessExpression(call.expression) &&
      ts.isIdentifier(call.expression.expression) &&
      call.expression.expression.text === 'batch' &&
      call.expression.name.text === 'commit'
  );
  const telegramDispatchCall = effectCalls.find(
    (call) =>
      ts.isIdentifier(call.expression) &&
      call.expression.text === 'handleBroadcastTradeAlert'
  );
  assert.ok(batchCommitCall);
  assert.ok(telegramDispatchCall);

  const enclosingTry = (node: ts.Node): ts.TryStatement | undefined => {
    let ancestor = node.parent;
    while (ancestor && !ts.isTryStatement(ancestor)) {
      ancestor = ancestor.parent;
    }
    return ancestor && ts.isTryStatement(ancestor) ? ancestor : undefined;
  };
  const batchTry = enclosingTry(batchCommitCall);
  const telegramTry = enclosingTry(telegramDispatchCall);
  assert.ok(batchTry);
  assert.ok(telegramTry);
  assert.notEqual(batchTry, telegramTry);
  assert.ok(batchTry.catchClause);
  assert.ok(
    batchTry.catchClause.block.getText(sourceFile).includes('handleFirestoreError')
  );
  assert.ok(
    !batchTry.tryBlock
      .getText(sourceFile)
      .includes('handleBroadcastTradeAlert')
  );
  assert.ok(
    telegramTry.tryBlock.getText(sourceFile).includes('handleBroadcastTradeAlert')
  );
  assert.ok(
    !telegramTry.catchClause?.block
      .getText(sourceFile)
      .includes('handleFirestoreError')
  );
  assert.ok(
    telegramTry.catchClause?.block
      .getText(sourceFile)
      .includes('Telegram alert dispatch failed')
  );

  for (const effectCall of effectCalls) {
    let ancestor: ts.Node | undefined = effectCall;
    while (ancestor && ancestor !== publishCallback) {
      ancestor = ancestor.parent;
    }
    assert.equal(
      ancestor,
      publishCallback,
      'Firestore and Telegram effects must remain inside the validated callback'
    );
  }
});
