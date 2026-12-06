import { describe, expect, test } from "bun:test";
import {
  HOME_ACTIVITIES,
  getContactSubject,
  getProgramContactUrl,
  getProgramDestination,
  getSlideContactLabel,
  getSlideContactUrl,
  getSlideDestination,
} from "../../src/lib/homeActivities";

describe("landing page activity buttons", () => {
  test("the eight activities each lead to their own page", () => {
    expect(HOME_ACTIVITIES.map((a) => [a.id, a.path])).toEqual([
      ["weekend-tamasha", "/group-activities/weekend-tamasha"],
      ["homeschooling", "/programs/homeschooling"],
      ["little-forest", "/programs/little-forest"],
      ["school-adventures", "/programs/school-experience"],
      ["team-building", "/group-activities/team-building"],
      ["parties", "/group-activities/parties"],
      ["kenyan-experiences", "/experiences/kenyan-experiences"],
      ["camps", "/camp"],
    ]);
  });

  test("primary button uses the chosen page, then the detail page, then the activity", () => {
    expect(getSlideDestination({ title: "Anything", link: "/group-activities/parties", detailPageSlug: "archery" })).toBe("/group-activities/parties");
    expect(getSlideDestination({ title: "Archery", detailPageSlug: "archery" })).toBe("/activity/archery");
    expect(getSlideDestination({ title: "Homeschooling Outdoor Experiences" })).toBe("/programs/homeschooling");
    expect(getSlideDestination({ title: "Something new" })).toBe("/programs");
  });

  test("unsafe links are never followed", () => {
    expect(getSlideDestination({ title: "Archery", link: "javascript:alert(1)" })).toBe("/programs");
    expect(getSlideDestination({ title: "Archery", link: "//evil.example" })).toBe("/programs");
    expect(getSlideDestination({ title: "Archery", link: "https://example.com/x" })).toBe("https://example.com/x");
  });

  test("secondary button goes to the contact page naming the activity", () => {
    expect(getSlideContactUrl({ title: "Weekend Tamasha" })).toBe("/contact?program=weekend-tamasha");
    expect(getSlideContactUrl({ title: "Fun day", link: "/camp" })).toBe("/contact?program=camps");
    expect(getSlideContactUrl({ title: "Horse Riding", detailPageSlug: "horse-riding" })).toBe("/contact?program=Horse%20Riding");
  });

  test("older slides show the contact label until they are saved again", () => {
    expect(getSlideContactLabel({ secondaryButtonText: "View about the program" })).toBe("Contact Us");
    expect(getSlideContactLabel({ link: "/camp", secondaryButtonText: "Ask about camps" })).toBe("Ask about camps");
    expect(getSlideContactLabel({ link: "/camp", secondaryButtonText: " " })).toBe("Contact Us");
  });

  test("programme cards resolve live CMS titles", () => {
    expect(getProgramDestination("school-adventures", "School Adventures")).toBe("/programs/school-experience");
    expect(getProgramDestination("team-building-&-parties", "Team Building & Parties")).toBe("/group-activities/team-building");
    expect(getProgramDestination("homeschooling-outdoor-experiences", "Homeschooling Outdoor Experiences")).toBe("/programs/homeschooling");
    expect(getProgramDestination("kenyan-experiences-(5-day)", "Kenyan Experiences (5-Day)")).toBe("/experiences/kenyan-experiences");
    expect(getProgramDestination("camps", "Camps")).toBe("/camp");
    expect(getProgramDestination("chess-club", "Chess Club")).toBe("/programs/chess-club");
    expect(getProgramContactUrl("little-forest-explorers", "Little Forest Explorers")).toBe("/contact?program=little-forest");
  });

  test("contact subject is prefilled from the link", () => {
    expect(getContactSubject("weekend-tamasha")).toBe("Weekend Tamasha enquiry");
    expect(getContactSubject("Horse Riding")).toBe("Horse Riding enquiry");
    expect(getContactSubject("<b>x</b>")).toBe("bx/b enquiry");
    expect(getContactSubject("")).toBe("");
  });
});
