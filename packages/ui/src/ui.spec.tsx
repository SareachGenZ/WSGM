import { renderToStaticMarkup } from "react-dom/server";
import {
  AlertBanner,
  AnimatedCounter,
  AnimatedProgress,
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  CircularProgress,
  DataTable,
  EmptyState,
  GradientCard,
  IconGrid,
  Input,
  MoneyDisplay,
  Select,
  SkeletonCard,
  SkeletonTable,
  StatusBadge,
  Textarea,
  WgmsLogoMark,
  formatNativeCurrency,
} from "./index.js";

describe("@wgms/ui", () => {
  it("formats KHR and USD natively and renders Unknown for null estimates (BR-04, BR-05)", () => {
    expect(formatNativeCurrency("200000", "KHR")).toBe("200,000 KHR");
    expect(formatNativeCurrency("150.5", "USD")).toBe("$150.50 USD");
    expect(formatNativeCurrency(null, null)).toBe("Unknown");
    expect(renderToStaticMarkup(<MoneyDisplay amount={null} currency="USD" />)).toContain(
      "Unknown",
    );
  });

  it("renders accessible labels, button busy states, and semantic alerts", () => {
    const badgeHtml = renderToStaticMarkup(<StatusBadge status="REQUIRES_CORRECTION" />);
    expect(badgeHtml).toContain("Correction Required");

    const alertHtml = renderToStaticMarkup(
      <AlertBanner tone="error" title="Version conflict">
        Reload and review before retrying.
      </AlertBanner>,
    );
    expect(alertHtml).toContain('role="alert"');
    expect(alertHtml).toContain("Version conflict");

    const btnHtml = renderToStaticMarkup(<Button loading>Submit Gift</Button>);
    expect(btnHtml).toContain("disabled");
    expect(btnHtml).toContain('aria-busy="true"');

    const cardHtml = renderToStaticMarkup(
      <Card>
        <CardHeader>
          <CardTitle>Summary</CardTitle>
          <CardDescription>Snapshot</CardDescription>
        </CardHeader>
        <CardContent>Ready</CardContent>
        <CardFooter>Updated</CardFooter>
      </Card>,
    );
    expect(cardHtml).toContain("Summary");
    expect(cardHtml).toContain("Snapshot");
    expect(cardHtml).toContain("Updated");
  });

  it("renders ported DropX UI primitives accessibly", () => {
    expect(renderToStaticMarkup(<Avatar name="Dara Sok" />)).toContain("DS");
    expect(renderToStaticMarkup(<Badge variant="success">Verified</Badge>)).toContain("Verified");
    expect(renderToStaticMarkup(<Checkbox label="Confirm" defaultChecked />)).toContain("Confirm");
    expect(renderToStaticMarkup(<Input label="Guest name" error="Required" />)).toContain(
      'aria-invalid="true"',
    );
    expect(
      renderToStaticMarkup(
        <Select label="Currency">
          <option value="USD">USD</option>
        </Select>,
      ),
    ).toContain("Currency");
    expect(renderToStaticMarkup(<Textarea label="Notes" />)).toContain("Notes");
    expect(renderToStaticMarkup(<EmptyState title="No guests yet" />)).toContain("No guests yet");
    expect(
      renderToStaticMarkup(<GradientCard title="Verified USD" value="$150.00" variant="rose" />),
    ).toContain("$150.00");
    expect(
      renderToStaticMarkup(<AnimatedProgress value={50} label="Confirmed" showValue />),
    ).toContain('role="progressbar"');
    expect(renderToStaticMarkup(<CircularProgress value={75} label="Completion" />)).toContain(
      "75%",
    );
    expect(renderToStaticMarkup(<AnimatedCounter value={42} />)).toContain("42");
    expect(renderToStaticMarkup(<WgmsLogoMark />)).toContain("WGMS");
    expect(renderToStaticMarkup(<SkeletonCard />)).toContain('aria-busy="true"');
    expect(renderToStaticMarkup(<SkeletonTable rows={2} />)).toContain('aria-busy="true"');
    expect(
      renderToStaticMarkup(<IconGrid items={[{ name: "Gifts", icon: <span>G</span> }]} />),
    ).toContain("Gifts");
    expect(
      renderToStaticMarkup(
        <DataTable
          rows={[{ id: "1", name: "Sokha" }]}
          getRowKey={(r) => r.id}
          columns={[{ key: "name", header: "Guest", cell: (r) => r.name }]}
        />,
      ),
    ).toContain("Sokha");
  });
});
