export interface ShareTradePipValidationError {
  field: 'autoProfitPips' | 'autoNearTpBufferPips';
  message: string;
}

export type ShareTradeNearTpSettings =
  | {
      valid: false;
      error: ShareTradePipValidationError;
    }
  | {
      valid: true;
      autoNearTp1Enabled: boolean;
      autoNearTp2Enabled: boolean;
      autoNearTpBufferPips?: number;
    };

export type ShareTradeProfitSettings =
  | {
      valid: false;
      error: ShareTradePipValidationError;
    }
  | {
      valid: true;
      autoProfitPips?: number;
    };

export function validateShareTradePipSettings(values: {
  autoProfitPips?: unknown;
  autoNearTpBufferPips?: unknown;
}): ShareTradePipValidationError | null {
  const { autoProfitPips, autoNearTpBufferPips } = values;

  if (
    autoProfitPips !== undefined &&
    (typeof autoProfitPips !== 'number' ||
      !Number.isFinite(autoProfitPips) ||
      autoProfitPips <= 0 ||
      autoProfitPips > 10_000)
  ) {
    return {
      field: 'autoProfitPips',
      message:
        'Running in profit pip milestone must be a positive finite number no greater than 10,000.',
    };
  }

  if (
    autoNearTpBufferPips !== undefined &&
    (typeof autoNearTpBufferPips !== 'number' ||
      !Number.isFinite(autoNearTpBufferPips) ||
      autoNearTpBufferPips <= 0 ||
      autoNearTpBufferPips > 5_000)
  ) {
    return {
      field: 'autoNearTpBufferPips',
      message:
        'Near-TP buffer must be a positive finite number no greater than 5,000.',
    };
  }

  return null;
}

export function getShareTradeProfitSettings(values: {
  enabled: boolean;
  autoProfitPips?: unknown;
}): ShareTradeProfitSettings {
  if (!values.enabled) {
    return { valid: true };
  }

  const originalError = validateShareTradePipSettings({
    autoProfitPips: values.autoProfitPips ?? null,
  });
  if (originalError) {
    return { valid: false, error: originalError };
  }

  const originalProfitPips = values.autoProfitPips;
  if (typeof originalProfitPips !== 'number') {
    return {
      valid: false,
      error: {
        field: 'autoProfitPips',
        message:
          'Running in profit pip milestone must be a positive finite number no greater than 10,000.',
      },
    };
  }

  const roundedProfitPips = Number(originalProfitPips.toFixed(1));
  if (roundedProfitPips < 0.1) {
    return {
      valid: false,
      error: {
        field: 'autoProfitPips',
        message:
          'Running in Profit pip milestone must be at least 0.1 pips.',
      },
    };
  }

  return { valid: true, autoProfitPips: roundedProfitPips };
}

export function getShareTradeNearTpSettings(values: {
  tp1?: string;
  tp2?: string;
  autoNearTp1Enabled: boolean;
  autoNearTp2Enabled: boolean;
  autoNearTpBufferPips?: unknown;
}): ShareTradeNearTpSettings {
  const autoNearTp1Enabled =
    Boolean(values.tp1?.trim()) && values.autoNearTp1Enabled;
  const autoNearTp2Enabled =
    Boolean(values.tp2?.trim()) && values.autoNearTp2Enabled;

  if (!autoNearTp1Enabled && !autoNearTp2Enabled) {
    return {
      valid: true,
      autoNearTp1Enabled: false,
      autoNearTp2Enabled: false,
    };
  }

  const error = validateShareTradePipSettings({
    autoNearTpBufferPips: values.autoNearTpBufferPips ?? null,
  });
  if (error) {
    return { valid: false, error };
  }

  const bufferPips = values.autoNearTpBufferPips;
  if (typeof bufferPips !== 'number') {
    return {
      valid: false,
      error: {
        field: 'autoNearTpBufferPips',
        message:
          'Near-TP buffer must be a positive finite number no greater than 5,000.',
      },
    };
  }

  const roundedBufferPips = Number(bufferPips.toFixed(1));
  if (roundedBufferPips <= 0) {
    return {
      valid: false,
      error: {
        field: 'autoNearTpBufferPips',
        message: 'Near-TP buffer must be at least 0.1 pips.',
      },
    };
  }

  return {
    valid: true,
    autoNearTp1Enabled,
    autoNearTp2Enabled,
    autoNearTpBufferPips: roundedBufferPips,
  };
}

export async function runShareTradeIfPipSettingsValid(
  values: {
    autoProfitPips?: unknown;
    autoNearTpBufferPips?: unknown;
  },
  onInvalid: (error: ShareTradePipValidationError) => void,
  publish: () => Promise<void>
): Promise<void> {
  const error = validateShareTradePipSettings(values);
  if (error) {
    onInvalid(error);
    return;
  }

  await publish();
}
