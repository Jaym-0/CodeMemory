"use client";

import Link from "next/link";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useRef } from "react";

export default function Home() {
  const container = useRef(null);

  useGSAP(
    () => {
      const tl = gsap.timeline();
      tl.from("#bg-image", {
        opacity: 0,
        duration: 1.2,
        ease: "power3.out",
      });
      tl.from(".hero-nav", {
        y: -30,
        opacity: 0,
        duration: 0.7,
        ease: "power3.out",
      })
        .from(
          ".hero-title",
          {
            x: -120,
            opacity: 0,
            duration: 1,
            ease: "power3.out",
          },
          "-=0.3",
        )
        .from(
          ".hero-description",
          {
            x: -100,
            opacity: 0,
            duration: 0.8,
            ease: "power3.out",
          },
          "-=0.6",
        )
        .from(
          ".hero-buttons",
          {
            x: -80,
            opacity: 0,
            duration: 0.7,
            ease: "power3.out",
          },
          "-=0.5",
        )
        .from(
          ".feature-card",
          {
            y: 60,
            opacity: 0,
            duration: 0.7,
            stagger: 0.2,
            ease: "power3.out",
          },
          "-=0.2",
        )
        .from(
          ".footer",
          {
            opacity: 0,
            duration: 0.5,
          },
          "-=0.2",
        );
    },
    { scope: container },
  );

  return (
    <main ref={container} className="relative min-h-screen w-full text-white">
      {/* Background */}
      <div
        id="bg-image"
        className="fixed inset-0 -z-10 bg-[linear-gradient(rgba(5,15,35,0.70),rgba(10,25,55,0.75)),url('https://images.pexels.com/photos/12489348/pexels-photo-12489348.jpeg')] bg-cover bg-center bg-no-repeat"
      />

      {/* NAV */}
      <nav className="hero-nav fixed top-0 left-0 right-0 z-50 bg-[#0a0f1f]/60 backdrop-blur-lg border-b border-white/10 shadow-[0_4px_30px_rgba(0,0,0,0.3)]">
        <div className="flex items-center justify-between px-8 py-5 max-w-6xl mx-auto">
          <span className="text-xl font-bold">
            Code<span className="text-indigo-500">Memory</span>
          </span>

          <div className="flex items-center gap-4">
            <Link
              href="/login"
              className="text-gray-300 bg-transparent border border-gray-500 px-5 py-2 rounded-xl hover:border-white hover:text-white font-medium transition-colors"
            >
              Login
            </Link>

            <Link
              href="/register"
              className="bg-indigo-600 hover:bg-indigo-700 px-5 py-2 rounded-lg font-semibold transition-colors"
            >
              Register
            </Link>
          </div>
        </div>
      </nav>

      {/* HERO */}
      <section className="min-h-[85vh] flex flex-col justify-center items-end text-right px-8 md:px-16 pt-24">
        <h1 className="hero-title text-6xl font-bold max-w-3xl">
          Every Commit
          <span className="text-indigo-500"> Has a Story.</span>
        </h1>

        <p className="hero-description mt-8 text-xl text-gray-400 max-w-2xl">
          CodeMemory AI remembers <b>why</b> code changed—not just <b>what</b>{" "}
          changed. Connect your GitHub repository and let AI explain commits,
          architecture, project memory, and documentation.
        </p>

        <div className="hero-buttons flex justify-end gap-5 mt-12">
          <Link
            href="/login"
            className="bg-indigo-600 hover:bg-indigo-700 px-8 py-4 rounded-xl font-semibold"
          >
            Get Started
          </Link>

          <Link
            href="/register"
            className="border border-gray-600 hover:border-white px-8 py-4 rounded-xl"
          >
            Register
          </Link>
        </div>
      </section>

 <section className="grid md:grid-cols-3 gap-8 max-w-6xl mx-auto px-8 pb-24">
        <div className="feature-card bg-neutral-900 rounded-2xl p-8">
          <h2 className="text-2xl font-semibold mb-4">AI Commit Analysis</h2>

          <p className="text-gray-400">
            Understand every commit with AI-generated explanations, impact
            analysis and risks.
          </p>
        </div>

        <div className="feature-card bg-neutral-900 rounded-2xl p-8">
          <h2 className="text-2xl font-semibold mb-4">Project Memory</h2>

          <p className="text-gray-400">
            Remember why code changed forever instead of just viewing git diffs.
          </p>
        </div>

        <div className="feature-card bg-neutral-900 rounded-2xl p-8">
          <h2 className="text-2xl font-semibold mb-4">Ask Your Code</h2>

          <p className="text-gray-400">
            Ask questions like
            <br />
            "Related to your <span className="text-indigo-400">Code</span>"
          </p>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="footer py-8 text-center font-medium text-gray-500">
        © Jaym • <span className="text-indigo-400">CodeMemory</span>
      </footer>
    </main>
  );
}