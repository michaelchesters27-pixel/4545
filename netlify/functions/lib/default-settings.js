const DEFAULT_SETTINGS = {
  symbol: 'XAU/USD',
  bot_enabled: true,
  auto_trading_enabled: false,
  test_mode: true,
  one_active_trade_only: true,
  magic_number: 270528,
  fixed_lot_size: 0.01,
  max_lot_size: 0.05,
  max_trades_per_day: 3,
  cooldown_minutes_after_close: 30,
  pending_expiry_minutes: 45,
  weekend_mode: 'off',
  active_windows: [
    { name: 'London AM', start: '08:00', end: '11:00', enabled: true },
    { name: 'NY/London overlap', start: '13:30', end: '16:00', enabled: true }
  ],

  // Strategy settings
  h1_ema_period: 50,
  h4_ema_period: 200,
  atr_period: 14,
  min_setup_score: 72,
  min_displacement_atr: 0.85,
  sweep_buffer_atr: 0.04,
  sl_buffer_atr: 0.12,
  lookback_swing_candles: 36,
  use_previous_day_levels: true,
  use_asia_levels: true,
  use_recent_swing_levels: true,

  // Trigger-proof manager
  proof_rr: 0.30,
  proof_timeout_minutes: 9,
  protection_rr: 0.50,
  final_tp_rr: 1.50,
  weak_trade_action: 'CLOSE_EARLY', // CLOSE_EARLY, TIGHTEN_ONLY, HOLD
  early_exit_max_loss_rr: 0.35,
  move_sl_to_breakeven_at_protection: true,
  breakeven_buffer_points: 15,
  trail_after_rr: 0.90,
  trailing_distance_rr: 0.35,
  monitor_interval_seconds: 10,

  // Safety filters
  max_spread_points: 55,
  require_active_window_for_new_setups: true,
  allow_synthetic_data: false,

  updated_by: 'default'
};

module.exports = { DEFAULT_SETTINGS };
