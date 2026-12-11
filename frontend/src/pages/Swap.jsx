
import { useState, useEffect, useContext } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { FiSettings, FiRepeat } from "react-icons/fi";
import { FaChevronDown } from "react-icons/fa";
import { getOrder, tokenList, searchToken, executeOrder } from "../api/jupyter";
import { useWallet } from "../hooks/contextHooks/useWalletHook.js";
import { UserContext } from "../context/UserContext";
import { Link } from "react-router-dom";
import { VersionedTransaction } from "@solana/web3.js";
import { toast } from "react-toastify";

export default function Swap({ walletAddress }) {
  const [sellAmount, setSellAmount] = useState("");
  const [buyAmount, setBuyAmount] = useState("");
  const [tokenArray, setTokenArray] = useState([]);
  const [selectedSellToken, setSelectedSellToken] = useState(null);
  const [selectedBuyToken, setSelectedBuyToken] = useState(null);
  const [showSellModal, setShowSellModal] = useState(false);
  const [showBuyModal, setShowBuyModal] = useState(false);
  const [customSlippage, setCustomSlippage] = useState("");
  const [showSlippagePopup, setShowSlippagePopup] = useState(false);
  const [slippage, setSlippage] = useState("0.5");
  const [searchTerm, setSearchTerm] = useState("");
  const { balance, wallet } = useWallet(); // Ensure wallet signer is pulled from hook/context
  const { user } = useContext(UserContext);
  const [shortAdd, setShortAdd] = useState(null);
  const [openDropdown, setOpenDropdown] = useState(false);
  const [orderResponseTransaction, setOrderResponseTransaction] = useState("");
  const [sendRequestId, setSendRequestId] = useState(null);
      // const [showHighImpactModal, setShowHighImpactModal] = useState(false);
  const [confirmInput, setConfirmInput] = useState("");

  // Quote & UI states
  const [quoteSummary, setQuoteSummary] = useState(null);
  const [showRouteBreakdown, setShowRouteBreakdown] = useState(false);
  const [showHighImpactModal, setShowHighImpactModal] = useState(false);

  const shortenAddress = (addr) =>
    addr ? setShortAdd(addr.slice(0, 6) + "..." + addr.slice(-6)) : "";

  // Load token list on mount
  useEffect(() => {
    const fetchTokens = async () => {
      try {
        const res = await tokenList();
        setTokenArray(res);
      } catch (err) {
        console.log(err);
      }
    };
    fetchTokens();
    if (user?.walletAddress) shortenAddress(user.walletAddress);
  }, [user?.walletAddress]);

  // Fetch Quote (Single consolidated effect)
  useEffect(() => {
    const fetchBuyAmount = async () => {
      if (
        !selectedSellToken ||
        !selectedBuyToken ||
        !sellAmount ||
        parseFloat(sellAmount) <= 0
      ) {
        setBuyAmount("");
        setQuoteSummary(null);
        return;
      }

      const activeSlippage = parseFloat(slippage) > 0 ? parseFloat(slippage) : 0.5;
      const slippageBps = Math.round(activeSlippage * 100);
      const sellDecimals = selectedSellToken.decimals ?? 9;
      const buyDecimals = selectedBuyToken.decimals ?? 6;
      const rawSellAmount = Math.floor(
        parseFloat(sellAmount) * 10 ** sellDecimals
      ).toString();

      try {
        const res = await getOrder({
          inputMint: selectedSellToken.id,
          outputMint: selectedBuyToken.id,
          amount: rawSellAmount,
          taker: user?.walletAddress,
          slippageBps,
        });

        if (!res?.outAmount) return;

        // 1. Expected Output & Minimum Received
        const expectedOut = Number(res.outAmount) / 10 ** buyDecimals;
        const minReceived = res.otherAmountThreshold
          ? Number(res.otherAmountThreshold) / 10 ** buyDecimals
          : expectedOut * (1 - activeSlippage / 100);

        // 2. Network Fee in SOL
        const totalFeeLamports =
          (res.signatureFeeLamports || 0) +
          (res.prioritizationFeeLamports || 0) +
          (res.rentFeeLamports || 0);
        const networkFeeSol = totalFeeLamports / 1e9;

        // 3. Price Impact (converts raw decimal "-0.025..." -> 2.5%)
        const rawImpact = Number(res.priceImpact ?? res.priceImpactPct ?? 0);
        const priceImpact = Number.isFinite(rawImpact)
          ? Math.abs(rawImpact) 
          : 0;

        // 4. Parse Route Plan from Jupiter response
        const routeSteps = Array.isArray(res.routePlan)
          ? res.routePlan.map((step) => ({
              label: step.swapInfo?.label || "Direct Route",
              percent: step.percent ?? 100,
              inputMint: step.swapInfo?.inputMint,
              outputMint: step.swapInfo?.outputMint,
            }))
          : [];

        setBuyAmount(expectedOut.toFixed(6).replace(/\.?0+$/, ""));
        setOrderResponseTransaction(res.transaction || null);
        setSendRequestId(res.requestId);

        setQuoteSummary({
          expectedOutput: expectedOut.toFixed(6).replace(/\.?0+$/, ""),
          minReceived: minReceived.toFixed(6).replace(/\.?0+$/, ""),
          networkFeeSol: networkFeeSol.toFixed(6).replace(/\.?0+$/, ""),
          isGasless: Boolean(res.gasless),
          appliedSlippage: activeSlippage,
          priceImpact,
          routeSteps,
        });
      } catch (err) {
        console.error("Quote fetch error:", err);
        setQuoteSummary(null);
      }
    };

    const timeout = setTimeout(fetchBuyAmount, 300);
    return () => clearTimeout(timeout);
  }, [sellAmount, selectedSellToken, selectedBuyToken, slippage, user?.walletAddress]);

  // Token Search
  useEffect(() => {
    const fetchSearchTokens = async () => {
      if (!searchTerm.trim()) {
        const res = await tokenList();
        setTokenArray(res);
        return;
      }
      try {
        const res = await searchToken(searchTerm.trim());
        setTokenArray(res);
      } catch (error) {
        console.log("Error fetching search results:", error);
      }
    };

    const timeout = setTimeout(fetchSearchTokens, 200);
    return () => clearTimeout(timeout);
  }, [searchTerm]);

  const handleSlippageSelect = (val) => {
    setSlippage(val);
    setCustomSlippage("");
  };

  const handleConfirmSlippage = () => {
    if (customSlippage.trim() === "") {
      setShowSlippagePopup(false);
      return;
    }

    const parsed = parseFloat(customSlippage);
    if (isNaN(parsed) || parsed < 0.01 || parsed > 100) {
      toast.error("Slippage must be between 0.01% and 100%");
      return;
    }

    const cleanSlippage = (Math.round(parsed * 100) / 100).toString();
    setSlippage(cleanSlippage);
    setShowSlippagePopup(false);
  };

  const safeSignTransaction = (transactionBase64, signerWallet) => {
    try {
      if (!transactionBase64) {
        toast.error("No transaction available to sign.");
        return null;
      }
      const transaction = VersionedTransaction.deserialize(
        Buffer.from(transactionBase64, "base64")
      );
      transaction.sign([signerWallet]);
      return Buffer.from(transaction.serialize()).toString("base64");
    } catch (error) {
      console.error("Error signing transaction:", error);
      toast.error("Error signing transaction");
      return null;
    }
  };

  // Feature 1: Color-coded Price Impact Helper
  const getPriceImpactMeta = (impact) => {
    if (impact >= 5) {
      return {
        label: "High Risk",
        textColor: "text-red-400",
        barColor: "bg-red-500",
        badgeBg: "bg-red-500/15 border-red-500/30",
        widthPct: Math.min((impact / 10) * 100, 100),
      };
    }
    if (impact >= 1) {
      return {
        label: "Moderate",
        textColor: "text-amber-400",
        barColor: "bg-amber-400",
        badgeBg: "bg-amber-500/15 border-amber-500/30",
        widthPct: Math.min((impact / 10) * 100, 100),
      };
    }
    return {
      label: "Low",
      textColor: "text-emerald-400",
      barColor: "bg-emerald-400",
      badgeBg: "bg-emerald-500/15 border-emerald-500/30",
      widthPct: Math.max(Math.min((impact / 10) * 100, 100), 8),
    };
  };

  // Feature 2: Intercept High-Impact Swaps Before Signature
  // const onSwapButtonClick = () => {
  //   if (!orderResponseTransaction || !sendRequestId) {
  //     return toast.error("Missing transaction or request ID.");
  //   }

  //   if (quoteSummary?.priceImpact >= 5) {
  //     setShowHighImpactModal(true);
  //     return;
  //   }

  //   executeVerifiedSwap();
  // };

  // const executeVerifiedSwap = async () => {
  //   setShowHighImpactModal(false);

  //   const signedTransaction = safeSignTransaction(
  //     orderResponseTransaction,
  //     wallet
  //   );
  //   if (!signedTransaction) return;

  //   try {
  //     const res = await executeOrder({
  //       signedTransaction,
  //       requestId: sendRequestId,
  //     });

  //     if (res?.status === "Success") {
  //       toast.success("Swap executed successfully");
  //     } else {
  //       toast.error(res?.error || "Swap failed on-chain");
  //     }
  //   } catch (err) {
  //     console.error("Swap failed:", err);
  //     toast.error("Swap failed");
  //   }
  // };




  // 1. Intercept High Risk (>= 5%) BEFORE checking balance or transaction ID
  const onSwapButtonClick = () => {
    const impact = quoteSummary?.priceImpact ?? 0;

    if (impact >= 5) {
      setConfirmInput(""); // Reset human input each time modal opens
      setShowHighImpactModal(true);
      return;
    }

    executeVerifiedSwap();
  };

  // 2. Runs after High Risk modal confirmation (or directly for < 5%)
  const executeVerifiedSwap = async () => {
    setShowHighImpactModal(false);
    setConfirmInput("");

    // Check transaction / request ID & show toast if missing
    if (!orderResponseTransaction || !sendRequestId) {
      return toast.error("Missing transaction or request ID.");
    }

    const signedTransaction = safeSignTransaction(
      orderResponseTransaction,
      wallet
    );
    if (!signedTransaction) {
      return toast.error("Cannot sign transaction. Please try again.");
    }

    try {
      const res = await executeOrder({
        signedTransaction,
        requestId: sendRequestId,
      });

      if (res?.status === "Success") {
        toast.success("Swap executed successfully");
      } else {
        toast.error(res?.error || "Swap failed on-chain");
      }
    } catch (err) {
      console.error("Swap failed:", err);
      toast.error("Swap failed");
    }
  };

  // Helper to resolve mint address to symbol for route display
  const resolveSymbol = (mint) => {
    if (!mint) return "Token";
    if (mint === selectedSellToken?.id) return selectedSellToken.symbol;
    if (mint === selectedBuyToken?.id) return selectedBuyToken.symbol;
    const found = tokenArray.find((t) => t.id === mint || t.address === mint);
    return found ? found.symbol : `${mint.slice(0, 4)}...${mint.slice(-4)}`;
  };

  

  return (
    <div className="max-h-screen">
      {/* Navbar */}
      <nav className="w-full">
        <div className="flex justify-between items-center h-16 px-6 max-w-6xl mx-auto mt-4 relative">
          {/* Logo */}
          <Link to="/">
            <div className="text-3xl font-semibold tracking-tight text-white">
              *Sandbox
            </div>
          </Link>

          {/* Center Nav Links */}
          <div className="flex space-x-8 bg-white/5 rounded-2xl px-4 py-2 items-center backdrop-blur-md">
            <Link to="/chat">
              <div className="text-white hover:text-gray-300 transition">
                Agent
              </div>
            </Link>
            <Link to="/dashboard">
              <div className="text-white hover:text-gray-300 transition">
                Dashboard
              </div>
            </Link>
          </div>

          {/* Wallet Address + Dropdown */}
          <div
            className="relative inline-block"
            onMouseEnter={() => setOpenDropdown(true)}
            onMouseLeave={() => setOpenDropdown(false)}
          >
            <div className="text-white cursor-pointer select-none bg-white/5 px-4 py-2 rounded-xl hover:bg-white/10 transition">
              {shortAdd || "Connect Wallet"}
            </div>

            <AnimatePresence>
              {openDropdown && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                  className="absolute right-0 top-[110%] bg-[#1A1A1A]/90 backdrop-blur-md border border-white/10 rounded-2xl shadow-lg w-64 p-3 z-50"
                >
                  <div className="p-2 rounded-lg hover:bg-white/10 transition">
                    <div className="font-semibold text-white">Balance</div>
                    <div className="text-sm text-gray-400">
                      {balance ?? 0} SOL
                    </div>
                  </div>
                  <div className="p-2 rounded-lg hover:bg-white/10 transition">
                    <div className="font-semibold text-white">Name</div>
                    <div className="text-sm text-gray-400">
                      {user?.name || "Anonymous"}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </nav>

      {/* Main Swap Container */}
      <div className="relative top-15 flex justify-center text-white">
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="bg-[#1A1A1A] w-[380px] md:w-[400px] rounded-3xl shadow-xl border border-[#2A2A2A] p-6 relative"
        >
          {/* Header & Slippage */}
          <div className="flex justify-between items-center mb-4">
            <div className="bg-[#121212]/70 flex rounded-md p-1 space-x-2 px-4">
              Swap
            </div>

            <div className="relative mr-4">
              <button
                onClick={() => setShowSlippagePopup(!showSlippagePopup)}
                className="flex items-center gap-4 text-sm text-gray-300 hover:text-white transition cursor-pointer"
              >
                <span>{slippage}%</span>
                <FiSettings className="w-4 h-4" />
              </button>

              {showSlippagePopup && (
                <div className="absolute -right-20 mt-3 bg-[#1C1C1C] border border-[#2B2B2B] rounded-xl w-[280px] p-3 shadow-lg z-50">
                  <p className="text-gray-300 font-medium text-sm mb-2">
                    Slippage Tolerance
                  </p>
                  <div className="flex gap-2 mb-3">
                    {["0.3", "0.5", "1"].map((val) => (
                      <button
                        key={val}
                        onClick={() => handleSlippageSelect(val)}
                        className={`px-3 py-1 rounded-lg text-sm ${
                          slippage === val
                            ? "bg-[#D18B42] text-black font-semibold"
                            : "bg-[#1A1A1A] text-gray-300 hover:bg-[#2B2B2B]"
                        }`}
                      >
                        {val}%
                      </button>
                    ))}
                    <input
                      type="number"
                      placeholder="Custom"
                      value={customSlippage}
                      onChange={(e) => setCustomSlippage(e.target.value)}
                      onFocus={() => setSlippage("")}
                      className="w-[80px] text-center bg-[#1A1A1A] text-gray-300 rounded-lg outline-none border border-[#2B2B2B] px-2"
                    />
                  </div>
                  <div className="flex justify-end gap-4">
                    <button
                      onClick={() => setShowSlippagePopup(false)}
                      className="text-gray-400 text-sm hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleConfirmSlippage}
                      className="text-[#D18B42] font-semibold text-sm cursor-pointer"
                    >
                      Confirm
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Sell Card */}
          <div className="bg-[#141414] rounded-2xl p-4 space-y-2 border border-[#2B2B2B]">
            <div className="flex justify-between text-sm text-gray-400">
              <span>Sell</span>
              <button
                className="text-[#D18B42] font-semibold cursor-pointer"
                onClick={() => setSellAmount(balance)}
              >
                Max
              </button>
            </div>
            <div className="flex justify-between items-center">
              <input
                type="number"
                value={sellAmount}
                placeholder="0"
                onChange={(e) => setSellAmount(e.target.value)}
                className="bg-transparent text-3xl font-semibold w-1/2 outline-none"
              />
              <div
                className="flex items-center space-x-2 bg-[#1E1E1E] px-3 py-1.5 rounded-xl cursor-pointer relative border border-gray-500"
                onClick={() => setShowSellModal(true)}
              >
                {selectedSellToken ? (
                  <>
                    <img
                      src={selectedSellToken.icon}
                      alt={selectedSellToken.symbol}
                      className="w-5 h-5"
                    />
                    <span className="text-white text-sm font-medium">
                      {selectedSellToken.symbol}
                    </span>
                  </>
                ) : (
                  <span>Select</span>
                )}
                <FaChevronDown className="text-gray-500 text-xs" />
              </div>
            </div>
            <p className="text-gray-500 text-xs">
              ${selectedSellToken && sellAmount ? (sellAmount * 191).toFixed(2) : "0.00"}
            </p>
          </div>

          {/* Middle Switch Arrow */}
          <div className="flex justify-center -mt-5">
            <motion.div
              whileTap={{ rotate: 180 }}
              className="bg-[#1E1E1E] w-9 h-9 rounded-full flex items-center justify-center cursor-pointer border border-[#2B2B2B] z-10"
              onClick={() => {
                const temp = selectedSellToken;
                setSelectedSellToken(selectedBuyToken);
                setSelectedBuyToken(temp);
                setBuyAmount(sellAmount);
              }}
            >
              <FiRepeat className="text-gray-300 text-lg" />
            </motion.div>
          </div>

          {/* Buy Card */}
          {/* Buy Card */}
          <div className="bg-[#252525] rounded-2xl p-4 -mt-3 mb-4 space-y-2 border border-[#2B2B2B]">
            <div className="flex justify-between text-sm text-gray-400">
              <span>Buy</span>

            </div>
            <div className="flex justify-between items-center">
              <input
                placeholder="0"
                value={buyAmount}
                className="bg-transparent text-3xl font-semibold w-1/2 outline-none"
                disabled
              />
              <div
                className="flex items-center space-x-2 bg-[#1E1E1E] px-3 py-1.5 rounded-xl cursor-pointer relative border border-gray-500"
                onClick={() => setShowBuyModal(true)}
              >
                {selectedBuyToken ? (
                  <>
                    <img
                      src={selectedBuyToken.icon}
                      alt={selectedBuyToken.symbol}
                      className="w-5 h-5"
                    />
                    <span className="text-white text-sm font-medium">
                      {selectedBuyToken.symbol}
                    </span>
                  </>
                ) : (
                  <span>Select</span>
                )}
                <FaChevronDown className="text-gray-500 text-xs" />
              </div>
            </div>
            <p className="text-gray-500 text-xs">${buyAmount || "0.00"}</p>
          </div>

          {/* Quote Summary Card (1. Price Impact Meter & 3. Expandable Route Breakdown) */}
          {quoteSummary &&
            selectedBuyToken &&
            (() => {
              const safeImpact = Number(quoteSummary?.priceImpact ?? 0);
              const impactMeta = getPriceImpactMeta(safeImpact);
              const hasRoute = quoteSummary.routeSteps?.length > 0;

              return (
                <div className="mb-4 p-3 rounded-xl bg-[#141414] border border-[#2B2B2B] text-xs space-y-2">
                  {/* Expected Output */}
                  <div className="flex justify-between text-gray-400">
                    <span>Expected Output</span>
                    <span className="text-gray-200 font-medium">
                      {quoteSummary.expectedOutput} {selectedBuyToken.symbol}
                    </span>
                  </div>

                  {/* Minimum Received */}
                  <div className="flex justify-between text-gray-400">
                    <span>
                      Minimum Received ({quoteSummary.appliedSlippage}% slippage)
                    </span>
                    <span className="text-[#D18B42] font-semibold">
                      {quoteSummary.minReceived} {selectedBuyToken.symbol}
                    </span>
                  </div>

                  {/* Network Fee */}
                  <div className="flex justify-between text-gray-400">
                    <span>Network Fee</span>
                    <span className="text-gray-200 font-medium">
                      {quoteSummary.isGasless ||
                      Number(quoteSummary.networkFeeSol) === 0
                        ? "Gasless (0 SOL)"
                        : `${quoteSummary.networkFeeSol} SOL`}
                    </span>
                  </div>

                  {/* 1. Color-Coded Price Impact Meter */}
                  <div className="pt-2 space-y-1.5 border-t border-[#2B2B2B]">
                    <div className="flex justify-between items-center text-gray-400">
                      <span>Price Impact</span>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${impactMeta.badgeBg} ${impactMeta.textColor}`}
                        >
                          {impactMeta.label}
                        </span>
                        <span className={`font-semibold ${impactMeta.textColor}`}>
                          {safeImpact < 0.01
                            ? "< 0.01%"
                            : `${safeImpact.toFixed(2)}%`}
                        </span>
                      </div>
                    </div>

                    {/* Visual Risk Bar */}
                    <div className="w-full h-1.5 bg-[#242424] rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${impactMeta.barColor}`}
                        style={{ width: `${impactMeta.widthPct}%` }}
                      />
                    </div>
                  </div>

                  {/* 3. Expandable Route Breakdown */}
                  <div className="pt-2 border-t border-[#2B2B2B]">
                    <button
                      type="button"
                      onClick={() => setShowRouteBreakdown(!showRouteBreakdown)}
                      className="w-full flex justify-between items-center text-gray-400 hover:text-gray-200 transition cursor-pointer"
                    >
                      <span>Order Routing</span>
                      <div className="flex items-center gap-1.5 text-gray-300 font-medium">
                        <span>
                          {hasRoute
                            ? `${quoteSummary.routeSteps.length} ${
                                quoteSummary.routeSteps.length === 1
                                  ? "hop"
                                  : "hops"
                              }`
                            : "Direct"}
                        </span>
                        <FaChevronDown
                          className={`w-3 h-3 transition-transform duration-200 ${
                            showRouteBreakdown ? "rotate-180" : ""
                          }`}
                        />
                      </div>
                    </button>

                    <AnimatePresence>
                      {showRouteBreakdown && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="overflow-hidden"
                        >
                          <div className="mt-2 pt-2 border-t border-[#242424] space-y-1.5">
                            {hasRoute ? (
                              quoteSummary.routeSteps.map((step, idx) => (
                                <div
                                  key={idx}
                                  className="flex items-center justify-between bg-[#1A1A1A] px-2.5 py-1.5 rounded-lg border border-[#262626]"
                                >
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[#D18B42] font-semibold">
                                      {step.percent}%
                                    </span>
                                    <span className="text-gray-300">
                                      {resolveSymbol(step.inputMint)} →{" "}
                                      {resolveSymbol(step.outputMint)}
                                    </span>
                                  </div>
                                  <span className="text-[11px] text-gray-400 bg-[#242424] px-1.5 py-0.5 rounded">
                                    {step.label}
                                  </span>
                                </div>
                              ))
                            ) : (
                              <div className="flex items-center justify-between bg-[#1A1A1A] px-2.5 py-1.5 rounded-lg border border-[#262626]">
                                <span className="text-gray-300">
                                  100% {selectedSellToken?.symbol} →{" "}
                                  {selectedBuyToken?.symbol}
                                </span>
                                <span className="text-[11px] text-gray-400 bg-[#242424] px-1.5 py-0.5 rounded">
                                  Jupiter Ultra
                                </span>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              );
            })()}

          {/* Swap Button */}
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            className={`w-full transition font-semibold py-3 rounded-2xl text-center text-lg cursor-pointer ${
              quoteSummary?.priceImpact >= 5
                ? "bg-red-500/20 border border-red-500/40 text-red-300 hover:bg-red-500/30"
                : "bg-gray-300/10 hover:bg-black/40 text-white"
            }`}
            onClick={onSwapButtonClick}
          >
            SWAP
            {/* {quoteSummary?.priceImpact >= 5 ? "SWAP (HIGH IMPACT)" : "SWAP"} */}
          </motion.button>

          {/* Footer Rate Info */}
          <div className="text-center text-gray-500 text-xs mt-4">
            {selectedSellToken && selectedBuyToken && sellAmount > 0
              ? `1 ${selectedSellToken.symbol} ≈ ${(
                  buyAmount / sellAmount
                ).toFixed(4)} ${selectedBuyToken.symbol}`
              : "Select tokens to see rate"}
          </div>
        </motion.div>

        {/* Token Selection Modal */}
        {/* Token Selection Modal */}
        {(showSellModal || showBuyModal) && (
          <div className="fixed inset-0 bg-black/30 backdrop-blur-md flex justify-center items-center z-50">
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="bg-[#121212]/90 border border-[#2B2B2B] rounded-2xl w-[400px] max-h-[80vh] shadow-2xl overflow-hidden flex flex-col"
            >
              {/* Modal Header */}
              <div className="flex justify-between items-center p-4 border-b border-[#2B2B2B]">
                <h2 className="text-white font-semibold text-lg tracking-wide">
                  {showSellModal
                    ? "Select Token to Sell"
                    : "Select Token to Buy"}
                </h2>
                <button
                  onClick={() => {
                    setShowSellModal(false);
                    setShowBuyModal(false);
                    setSearchTerm("");
                  }}
                  className="text-gray-400 hover:text-white transition cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {/* Search Bar */}
              <div className="p-4">
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Search name or paste address"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full py-2.5 pl-4 pr-10 rounded-xl bg-[#1A1A1A] text-white placeholder-gray-500 outline-none focus:ring-2 focus:ring-[#D18B42]/60 transition"
                  />
                  <svg
                    xmlns="http://w3.org"
                    className="absolute right-3 top-2.5 h-5 w-5 text-gray-400"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z"
                    />
                  </svg>
                </div>
              </div>

              <div className="px-5 pb-2" id="24hr">
                <p className="text-gray-300 font-semibold flex items-center gap-2">
                  <span className="text-lg">🔥</span>
                  <span>Top 24 hr Trending Tokens</span>
                </p>
              </div>

              {/* Token List */}
              <div className="overflow-y-auto scrollbar-hide px-2 pb-2">
                {tokenArray.length > 0 ? (
                  tokenArray.map((token) => (
                    <div
                      key={token.address || token.id}
                      className="flex items-center justify-between p-3 rounded-xl hover:bg-[#1E1E1E]/90 cursor-pointer transition"
                      onClick={() => {
                        if (showSellModal) setSelectedSellToken(token);
                        if (showBuyModal) setSelectedBuyToken(token);
                        setShowSellModal(false);
                        setShowBuyModal(false);
                        setSearchTerm("");
                      }}
                    >
                      <div className="flex items-center space-x-3">
                        <img
                          src={token.icon}
                          alt={token.symbol}
                          className="w-8 h-8 rounded-full"
                        />
                        <div>
                          <p className="text-white font-medium text-sm">
                            {token.symbol}
                          </p>
                          <p className="text-gray-400 text-xs">{token.name}</p>
                        </div>
                      </div>
                      <span className="text-gray-400 text-xs font-semibold">
                        {token.priceUsd
                          ? `$${Number(token.priceUsd).toFixed(2)}`
                          : ""}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="text-center text-gray-400 py-8 text-sm">
                    No tokens found
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </div>

      {/* High Price Impact Confirmation Modal */}
      {/* {showHighImpactModal && quoteSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-[#1C1C1C] border border-red-500/40 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 font-bold text-lg">
                !
              </div>
              <div>
                <h3 className="text-white font-semibold text-base">
                  High Price Impact Warning
                </h3>
                <p className="text-xs text-red-400 font-medium">
                  Estimated loss: {quoteSummary.priceImpact.toFixed(2)}%
                </p>
              </div>
            </div>

            <p className="text-sm text-gray-300 leading-relaxed">
              This swap has a price impact of{" "}
              <span className="text-red-400 font-semibold">
                {quoteSummary.priceImpact.toFixed(2)}%
              </span>
              . Due to low liquidity or trade size, you will receive
              significantly less{" "}
              <span className="text-white font-medium">
                {selectedBuyToken?.symbol}
              </span>{" "}
              than the current market rate.
            </p>

            <div className="bg-[#141414] border border-[#2B2B2B] rounded-xl p-3 text-xs space-y-1.5">
              <div className="flex justify-between text-gray-400">
                <span>You Pay</span>
                <span className="text-white font-medium">
                  {sellAmount} {selectedSellToken?.symbol}
                </span>
              </div>
              <div className="flex justify-between text-gray-400">
                <span>Minimum Received</span>
                <span className="text-red-400 font-semibold">
                  {quoteSummary.minReceived} {selectedBuyToken?.symbol}
                </span>
              </div>
            </div>

            <div className="flex gap-3 pt-1">
              <button
                onClick={() => setShowHighImpactModal(false)}
                className="flex-1 py-2.5 rounded-xl bg-[#2B2B2B] hover:bg-[#363636] text-white text-sm font-medium transition cursor-pointer"
              >
                Cancel Swap
              </button>
              <button
                onClick={executeVerifiedSwap}
                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold transition cursor-pointer"
              >
                Swap Anyway
              </button>
            </div>
          </div>
        </div>
      )} */}
            {/* High Price Impact Confirmation Modal (Requires Human Input) */}
      {showHighImpactModal && quoteSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-[#1C1C1C] border border-red-500/40 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 font-bold text-lg">
                !
              </div>
              <div>
                <h3 className="text-white font-semibold text-base">
                  High Price Impact Warning
                </h3>
                <p className="text-xs text-red-400 font-medium">
                  Estimated loss: {quoteSummary.priceImpact.toFixed(2)}%
                </p>
              </div>
            </div>

            <p className="text-sm text-gray-300 leading-relaxed">
              This swap has a price impact of{" "}
              <span className="text-red-400 font-semibold">
                {quoteSummary.priceImpact.toFixed(2)}%
              </span>
              . Due to low liquidity or trade size, you will receive
              significantly less{" "}
              <span className="text-white font-medium">
                {selectedBuyToken?.symbol}
              </span>{" "}
              than the current market rate.
            </p>

            <div className="bg-[#141414] border border-[#2B2B2B] rounded-xl p-3 text-xs space-y-1.5">
              <div className="flex justify-between text-gray-400">
                <span>You Pay</span>
                <span className="text-white font-medium">
                  {sellAmount} {selectedSellToken?.symbol}
                </span>
              </div>
              <div className="flex justify-between text-gray-400">
                <span>Minimum Received</span>
                <span className="text-red-400 font-semibold">
                  {quoteSummary.minReceived} {selectedBuyToken?.symbol}
                </span>
              </div>
            </div>

            {/* Human Input Field */}
            <div className="space-y-1.5">
              <label className="block text-xs text-gray-400">
                Type{" "}
                <span className="text-white font-mono font-semibold bg-[#2A2A2A] px-1.5 py-0.5 rounded">
                  CONFIRM
                </span>{" "}
                to continue:
              </label>
              <input
                type="text"
                placeholder='Type "CONFIRM"'
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                className="w-full py-2.5 px-3.5 rounded-xl bg-[#141414] border border-[#2B2B2B] text-white text-sm placeholder-gray-500 outline-none focus:border-red-500 transition"
              />
            </div>

            <div className="flex gap-3 pt-1">
              <button
                onClick={() => {
                  setShowHighImpactModal(false);
                  setConfirmInput("");
                }}
                className="flex-1 py-2.5 rounded-xl bg-[#2B2B2B] hover:bg-[#363636] text-white text-sm font-medium transition cursor-pointer"
              >
                Cancel Swap
              </button>
              <button
                disabled={confirmInput.trim().toUpperCase() !== "CONFIRM"}
                onClick={executeVerifiedSwap}
                className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition ${
                  confirmInput.trim().toUpperCase() === "CONFIRM"
                    ? "bg-red-600 hover:bg-red-500 text-white cursor-pointer"
                    : "bg-red-600/20 text-red-400/40 cursor-not-allowed"
                }`}
              >
                Swap Anyway
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}




