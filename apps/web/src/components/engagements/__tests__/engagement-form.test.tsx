import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EngagementDto } from "@/fetchers/clients/types";
import { EngagementForm } from "../engagement-form";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

const saved = (over: Partial<EngagementDto> = {}): EngagementDto => ({
  id: "e1",
  clientId: "c1",
  clientName: "Acme",
  clientIsArchived: false,
  name: "Work",
  type: "fixed_fee",
  status: "draft",
  startsOn: null,
  endsOn: null,
  defaultBillRate: null,
  budgetAmount: null,
  budgetSeconds: null,
  period: "none",
  rollover: "expire",
  rolloverCapSeconds: null,
  roundingIncrementMinutes: 0,
  notes: null,
  isArchived: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

function respondOk(body: unknown = saved(), status = 200) {
  mockFetch.mockResolvedValue({ ok: true, status, json: async () => body });
}

function respond400(errors: { field: string; message: string }[]) {
  mockFetch.mockResolvedValue({
    ok: false,
    status: 400,
    json: async () => ({
      error: { message: errors[0].message, code: "VAL_001", errors },
    }),
  });
}

const TYPE_LABEL = {
  retainer: /retainer/i,
  fixed_fee: /fixed fee/i,
  time_and_materials: /time and materials/i,
} as const;

type Fill = {
  type: keyof typeof TYPE_LABEL;
  name?: string;
  totalFee?: string;
  rate?: string;
  hours?: string;
  currency?: string;
};

async function fillAndSubmit(fill: Fill) {
  respondOk();
  const user = userEvent.setup();
  render(
    <EngagementForm
      workspaceId="ws1"
      clientId="c1"
      currency={fill.currency ?? "USD"}
    />,
    { wrapper },
  );
  await user.click(screen.getByRole("radio", { name: TYPE_LABEL[fill.type] }));
  await user.type(screen.getByLabelText(/^name/i), fill.name ?? "Work");
  if (fill.totalFee) {
    await user.type(screen.getByLabelText(/total fee/i), fill.totalFee);
  }
  if (fill.rate) {
    await user.type(screen.getByLabelText(/hourly rate/i), fill.rate);
  }
  if (fill.hours) {
    await user.type(screen.getByLabelText(/hours each period/i), fill.hours);
  }
  await user.click(screen.getByRole("button", { name: /create/i }));
}

const lastBody = () =>
  JSON.parse(mockFetch.mock.calls[mockFetch.mock.calls.length - 1][1].body);

beforeEach(() => {
  mockFetch.mockReset();
});

describe("EngagementForm: create", () => {
  it("asks for the type before anything else", () => {
    render(<EngagementForm workspaceId="ws1" clientId="c1" currency="USD" />, {
      wrapper,
    });
    expect(
      screen.getByRole("radiogroup", { name: /type of engagement/i }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/budget/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^name/i)).not.toBeInTheDocument();
  });

  it("shows period and rollover for a retainer", async () => {
    render(<EngagementForm workspaceId="ws1" clientId="c1" currency="USD" />, {
      wrapper,
    });
    await userEvent.click(screen.getByRole("radio", { name: /retainer/i }));
    expect(screen.getByLabelText(/billing period/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/unused hours/i)).toBeInTheDocument();
  });

  it("shows neither for a fixed fee", async () => {
    render(<EngagementForm workspaceId="ws1" clientId="c1" currency="USD" />, {
      wrapper,
    });
    await userEvent.click(screen.getByRole("radio", { name: /fixed fee/i }));
    expect(screen.queryByLabelText(/billing period/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/unused hours/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/total fee/i)).toBeInTheDocument();
  });

  it("reveals the cap field only for carry-with-a-cap", async () => {
    const user = userEvent.setup();
    render(<EngagementForm workspaceId="ws1" clientId="c1" currency="USD" />, {
      wrapper,
    });
    await user.click(screen.getByRole("radio", { name: /retainer/i }));
    expect(screen.queryByLabelText(/most hours/i)).not.toBeInTheDocument();
    await user.selectOptions(
      screen.getByLabelText(/unused hours/i),
      "carry_capped",
    );
    expect(screen.getByLabelText(/most hours/i)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/unused hours/i), "carry");
    expect(screen.queryByLabelText(/most hours/i)).not.toBeInTheDocument();
  });

  it("sends rolloverCapSeconds as null when moving away from a cap (edit)", async () => {
    respondOk();
    const user = userEvent.setup();
    render(
      <EngagementForm
        workspaceId="ws1"
        clientId="c1"
        currency="USD"
        engagement={saved({
          type: "retainer",
          period: "monthly",
          budgetSeconds: 360000,
          rollover: "carry_capped",
          rolloverCapSeconds: 36000,
        })}
      />,
      { wrapper },
    );
    expect(screen.getByLabelText(/most hours/i)).toHaveValue("10");
    await user.selectOptions(screen.getByLabelText(/unused hours/i), "expire");
    await user.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(lastBody()).toMatchObject({
      rollover: "expire",
      rolloverCapSeconds: null,
    });
  });

  it("labels rounding in words, not jargon", async () => {
    render(<EngagementForm workspaceId="ws1" clientId="c1" currency="USD" />, {
      wrapper,
    });
    await userEvent.click(
      screen.getByRole("radio", { name: /time and materials/i }),
    );
    expect(
      screen.getByText(/round each invoice line up to the nearest/i),
    ).toBeInTheDocument();
  });

  it("shows every validation error at once", async () => {
    render(<EngagementForm workspaceId="ws1" clientId="c1" currency="USD" />, {
      wrapper,
    });
    await userEvent.click(screen.getByRole("radio", { name: /retainer/i }));
    await userEvent.click(screen.getByRole("button", { name: /create/i }));
    const alerts = screen.getAllByRole("alert");
    expect(alerts.length).toBeGreaterThan(1);
    expect(mockFetch).not.toHaveBeenCalled();
    // Each error is tied to its field.
    const name = screen.getByLabelText(/^name/i);
    expect(name).toHaveAttribute("aria-invalid", "true");
    const describedBy = name.getAttribute("aria-describedby");
    expect(describedBy && document.getElementById(describedBy)).toBeTruthy();
  });

  it("submits money as minor units", async () => {
    await fillAndSubmit({ type: "fixed_fee", totalFee: "5,000.00" });
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(lastBody().budgetAmount).toBe(500000);
  });

  it("uses the client's currency exponent (JPY has no minor unit)", async () => {
    await fillAndSubmit({
      type: "fixed_fee",
      totalFee: "5,000",
      currency: "JPY",
    });
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(lastBody().budgetAmount).toBe(5000);
  });

  it("keeps rounding at none unless deliberately changed", async () => {
    await fillAndSubmit({ type: "time_and_materials", rate: "125.00" });
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const body = lastBody();
    expect(body.roundingIncrementMinutes).toBe(0);
    expect(body.defaultBillRate).toBe(12500);
    expect(body.clientId).toBe("c1");
    expect(body.workspaceId).toBe("ws1");
    expect(body.type).toBe("time_and_materials");
  });

  it("converts decimal hours to whole seconds exactly", async () => {
    await fillAndSubmit({ type: "retainer", hours: "37.5" });
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const body = lastBody();
    expect(body.budgetSeconds).toBe(135000);
    expect(body.period).toBe("monthly");
    expect(body.rollover).toBe("expire");
    expect(body).not.toHaveProperty("budgetAmount");
    expect(body).not.toHaveProperty("rolloverCapSeconds");
  });

  it("rejects hours with more precision than whole seconds", async () => {
    await fillAndSubmit({ type: "retainer", hours: "0.0001" });
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("shows an inline error for an unparseable amount and does not submit", async () => {
    await fillAndSubmit({ type: "fixed_fee", totalFee: "12abc" });
    const field = screen.getByLabelText(/total fee/i);
    expect(field).toHaveAttribute("aria-invalid", "true");
    const id = field.getAttribute("aria-describedby") as string;
    expect(document.getElementById(id)).toHaveAttribute("role", "alert");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("shows a server field error inline on that field", async () => {
    respond400([{ field: "period", message: "A retainer renews monthly." }]);
    const user = userEvent.setup();
    render(<EngagementForm workspaceId="ws1" clientId="c1" currency="USD" />, {
      wrapper,
    });
    await user.click(screen.getByRole("radio", { name: /retainer/i }));
    await user.type(screen.getByLabelText(/^name/i), "Support");
    await user.type(screen.getByLabelText(/hours each period/i), "10");
    await user.click(screen.getByRole("button", { name: /create/i }));
    const msg = await screen.findByText("A retainer renews monthly.");
    const period = screen.getByLabelText(/billing period/i);
    expect(period.getAttribute("aria-describedby")).toBe(msg.id);
  });
});

describe("EngagementForm: edit", () => {
  it("pre-fills and PATCHes only the update endpoint", async () => {
    respondOk();
    const user = userEvent.setup();
    const onDone = vi.fn();
    render(
      <EngagementForm
        workspaceId="ws1"
        clientId="c1"
        currency="USD"
        onDone={onDone}
        engagement={saved({
          name: "Website",
          budgetAmount: 500000,
          startsOn: "2026-03-01",
        })}
      />,
      { wrapper },
    );
    expect(screen.getByLabelText(/^name/i)).toHaveValue("Website");
    expect(screen.getByLabelText(/total fee/i)).toHaveValue("5000.00");
    expect(screen.getByLabelText(/starts on/i)).toHaveValue("2026-03-01");
    await user.clear(screen.getByLabelText(/^name/i));
    await user.type(screen.getByLabelText(/^name/i), "Website v2");
    await user.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toMatch(/\/engagements\/e1$/);
    expect(init.method).toBe("PATCH");
    expect(lastBody()).toMatchObject({
      name: "Website v2",
      type: "fixed_fee",
      budgetAmount: 500000,
    });
  });

  it("retainer to fixed fee drops retainer fields and needs a new total fee", async () => {
    respondOk();
    const user = userEvent.setup();
    render(
      <EngagementForm
        workspaceId="ws1"
        clientId="c1"
        currency="USD"
        engagement={saved({
          type: "retainer",
          period: "monthly",
          budgetSeconds: 360000,
          rollover: "carry",
        })}
      />,
      { wrapper },
    );
    await user.click(screen.getByRole("radio", { name: /fixed fee/i }));
    expect(screen.queryByLabelText(/billing period/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/total fee/i)).toHaveValue("");
    await user.click(screen.getByRole("button", { name: /save/i }));
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
    expect(mockFetch).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/total fee/i), "9000");
    await user.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const body = lastBody();
    expect(body.type).toBe("fixed_fee");
    expect(body.budgetAmount).toBe(900000);
    for (const key of [
      "period",
      "rollover",
      "budgetSeconds",
      "rolloverCapSeconds",
    ]) {
      expect(body).not.toHaveProperty(key);
    }
  });
});

describe("EngagementForm: required state", () => {
  it("exposes aria-required on required fields only", async () => {
    const user = userEvent.setup();
    render(<EngagementForm workspaceId="ws1" clientId="c1" currency="USD" />, {
      wrapper,
    });
    await user.click(
      screen.getByRole("radio", { name: /time and materials/i }),
    );
    expect(screen.getByText(/fields marked \* are required/i)).toBeVisible();
    expect(screen.getByLabelText(/hourly rate/i)).toHaveAttribute(
      "aria-required",
      "true",
    );
    expect(screen.getByLabelText(/not-to-exceed/i)).not.toHaveAttribute(
      "aria-required",
    );
    await user.click(screen.getByRole("radio", { name: /fixed fee/i }));
    expect(screen.getByLabelText(/total fee/i)).toHaveAttribute(
      "aria-required",
      "true",
    );
    await user.click(screen.getByRole("radio", { name: /retainer/i }));
    expect(screen.getByLabelText(/hours each period/i)).toHaveAttribute(
      "aria-required",
      "true",
    );
    await user.selectOptions(
      screen.getByLabelText(/unused hours/i),
      "carry_capped",
    );
    expect(screen.getByLabelText(/most hours/i)).toHaveAttribute(
      "aria-required",
      "true",
    );
  });
});
