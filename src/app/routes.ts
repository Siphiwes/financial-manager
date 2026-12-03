import type { AppRoute } from "../lib/router";
import {
  pageDashboard, pageIncome, pageExpenses, pageAccounts, pageCards, pageLoans,
  pageRecurring, pageBudgets, pageGoals, pageNetWorth, pageCalendar, pageReports,
  createIncome, receiveIncomeAction, removeIncome,
  createExpense, removeExpense,
  createAccount, removeAccount, createTransfer, removeTransfer,
  createCard, payCardAction, removeCard, removeCardPayment,
  createLoan, payLoanAction, removeLoan, removeLoanPayment,
  createRecurring, postRecurringAction, toggleRecurringAction, removeRecurring,
  saveBudgetAction, removeBudget,
  createGoal, contributeGoalAction, removeGoal, removeContribution,
  pageCurrencies, pageMerchants, saveCurrencyAction, saveRateAction, removeCurrency,
  refreshRatesAction, toggleAutoAction,
} from "./controllers/ledger";
import {
  pageImports, pageNewImport, pageImportDetail, importsTableFragment, templateCsv,
  createImport, toggleRow, flipRow, categoriseRow, dropRow,
  postImportAction, undoImportAction, removeImport,
} from "./controllers/imports";
import { aiThreadFragment, aiAsk, aiClear } from "./controllers/ai";

export const routes: AppRoute[] = [
  { method: "GET", path: "/", handler: pageDashboard },

  { method: "GET", path: "/ai/thread", handler: aiThreadFragment },
  { method: "POST", path: "/ai/chat", handler: aiAsk },
  { method: "DELETE", path: "/ai/chat", handler: aiClear },
  { method: "GET", path: "/income", handler: pageIncome },
  { method: "GET", path: "/expenses", handler: pageExpenses },
  { method: "GET", path: "/accounts", handler: pageAccounts },
  { method: "GET", path: "/cards", handler: pageCards },
  { method: "GET", path: "/loans", handler: pageLoans },
  { method: "GET", path: "/recurring", handler: pageRecurring },
  { method: "GET", path: "/budgets", handler: pageBudgets },
  { method: "GET", path: "/goals", handler: pageGoals },
  { method: "GET", path: "/net-worth", handler: pageNetWorth },
  { method: "GET", path: "/calendar", handler: pageCalendar },
  { method: "GET", path: "/reports", handler: pageReports },
  { method: "GET", path: "/currencies", handler: pageCurrencies },
  { method: "GET", path: "/merchants", handler: pageMerchants },

  { method: "GET", path: "/imports", handler: pageImports },
  { method: "GET", path: "/imports/new", handler: pageNewImport },
  { method: "GET", path: "/imports/table", handler: importsTableFragment },
  { method: "GET", path: "/imports/template.csv", handler: templateCsv },
  { method: "GET", path: "/imports/:id", handler: pageImportDetail },
  { method: "POST", path: "/imports", handler: createImport },
  { method: "POST", path: "/imports/rows/:id/toggle", handler: toggleRow },
  { method: "POST", path: "/imports/rows/:id/kind", handler: flipRow },
  { method: "POST", path: "/imports/rows/:id/category", handler: categoriseRow },
  { method: "DELETE", path: "/imports/rows/:id", handler: dropRow },
  { method: "POST", path: "/imports/:id/post", handler: postImportAction },
  { method: "POST", path: "/imports/:id/undo", handler: undoImportAction },
  { method: "DELETE", path: "/imports/:id", handler: removeImport },

  { method: "POST", path: "/income", handler: createIncome },
  { method: "POST", path: "/income/:id/receive", handler: receiveIncomeAction },
  { method: "DELETE", path: "/income/:id", handler: removeIncome },

  { method: "POST", path: "/expenses", handler: createExpense },
  { method: "DELETE", path: "/expenses/:id", handler: removeExpense },

  { method: "POST", path: "/accounts", handler: createAccount },
  { method: "DELETE", path: "/accounts/:id", handler: removeAccount },
  { method: "POST", path: "/transfers", handler: createTransfer },
  { method: "DELETE", path: "/transfers/:id", handler: removeTransfer },

  { method: "POST", path: "/cards", handler: createCard },
  { method: "POST", path: "/cards/:id/pay", handler: payCardAction },
  { method: "DELETE", path: "/cards/:id", handler: removeCard },
  { method: "DELETE", path: "/card-payments/:id", handler: removeCardPayment },

  { method: "POST", path: "/loans", handler: createLoan },
  { method: "POST", path: "/loans/:id/pay", handler: payLoanAction },
  { method: "DELETE", path: "/loans/:id", handler: removeLoan },
  { method: "DELETE", path: "/loan-payments/:id", handler: removeLoanPayment },

  { method: "POST", path: "/recurring", handler: createRecurring },
  { method: "POST", path: "/recurring/:id/post", handler: postRecurringAction },
  { method: "POST", path: "/recurring/:id/toggle", handler: toggleRecurringAction },
  { method: "DELETE", path: "/recurring/:id", handler: removeRecurring },

  { method: "POST", path: "/budgets", handler: saveBudgetAction },
  { method: "DELETE", path: "/budgets/:id", handler: removeBudget },

  { method: "POST", path: "/goals", handler: createGoal },
  { method: "POST", path: "/goals/:id/add", handler: contributeGoalAction },
  { method: "DELETE", path: "/goals/:id", handler: removeGoal },
  { method: "DELETE", path: "/contributions/:id", handler: removeContribution },

  { method: "POST", path: "/currencies", handler: saveCurrencyAction },
  { method: "POST", path: "/currencies/refresh", handler: refreshRatesAction },
  { method: "POST", path: "/currencies/:code/auto", handler: toggleAutoAction },
  { method: "POST", path: "/currencies/:code/rate", handler: saveRateAction },
  { method: "DELETE", path: "/currencies/:code", handler: removeCurrency },
];
