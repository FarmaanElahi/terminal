/**
 * Zerodha Main World Content Script
 *
 * Runs at document_start in the MAIN world across all frames on:
 * - *://kite.zerodha.com/*
 * - *://tv.zerodha.com/*
 */

import { zerodhaPatcher } from "../brokers/zerodha.js";

// Immediately install monkey patch traps before Zerodha's chart scripts run
zerodhaPatcher.install();
