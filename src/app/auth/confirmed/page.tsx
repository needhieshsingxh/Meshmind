"use client";
import {useEffect} from "react";
import Link from "next/link";
import {Brand} from "@/components/brand";
export default function Confirmed(){
  // Provider may return an implicit access token in the fragment. Meshmind uses
  // its own rotated server cookie after password login and never keeps that token.
  useEffect(()=>{if(window.location.hash)window.history.replaceState(null,"",window.location.pathname);},[]);
  return <main className="workspace-page"><section className="guest-panel"><Brand/><h1>Continue to sign in.</h1><p className="intro">If your verification link was accepted, sign in with your email and password to open your private workspace. If it expired, request a new signup email.</p><Link className="primary-button" href="/workspace?entry=login">Sign in</Link></section></main>;
}
