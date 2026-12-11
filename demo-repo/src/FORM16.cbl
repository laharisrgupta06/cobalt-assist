       IDENTIFICATION DIVISION.
       PROGRAM-ID. FORM16.
      *----------------------------------------------------------------*
      * YEAR-END ANNUAL TAX STATEMENT (FORM 16 PART B SUMMARY).        *
      * RECOMPUTES ANNUAL TAX DIRECTLY FROM THE EMPLOYEE MASTER.       *
      * ORIGINAL VERSION 2009 - SLAB LOGIC COPIED FROM OLD TAXCALC.    *
      *----------------------------------------------------------------*
       ENVIRONMENT DIVISION.
       INPUT-OUTPUT SECTION.
       FILE-CONTROL.
           SELECT EMP-FILE ASSIGN TO "EMPIN"
               ORGANIZATION IS LINE SEQUENTIAL.
           SELECT F16-FILE ASSIGN TO "F16OUT"
               ORGANIZATION IS LINE SEQUENTIAL.
       DATA DIVISION.
       FILE SECTION.
       FD  EMP-FILE.
       COPY EMPREC.
       FD  F16-FILE.
       01  F16-REC.
           05  F16-EMP-ID          PIC X(6).
           05  F16-PAN             PIC X(10).
           05  F16-GROSS-ANN       PIC 9(9)V99.
           05  F16-TAXABLE-ANN     PIC 9(9)V99.
           05  F16-TAX-ON-INCOME   PIC 9(9)V99.
           05  F16-REBATE-87A      PIC 9(9)V99.
           05  F16-CESS            PIC 9(7)V99.
           05  F16-TOTAL-TAX       PIC 9(9)V99.
       WORKING-STORAGE SECTION.
       COPY TAXSLAB.
       01  WS-EOF                  PIC X       VALUE "N".
       01  WS-GROSS-ANN            PIC 9(9)V99.
       01  WS-TAXABLE              PIC 9(9)V99.
       01  WS-TAX                  PIC 9(9)V99.
       01  WS-UPPER                PIC 9(9)V99.
       01  WS-PORTION              PIC 9(9)V99.
       01  WS-SLAB-TAX             PIC 9(9)V99.
       PROCEDURE DIVISION.
       MAIN-LINE.
           OPEN INPUT EMP-FILE
                OUTPUT F16-FILE
           READ EMP-FILE AT END MOVE "Y" TO WS-EOF END-READ
           PERFORM EMP-LOOP UNTIL WS-EOF = "Y"
           CLOSE EMP-FILE F16-FILE
           STOP RUN.
       EMP-LOOP.
           COMPUTE WS-GROSS-ANN =
               (EMP-BASIC-MON + EMP-HRA-MON + EMP-SPL-MON) * 12
           MOVE ZERO TO WS-TAXABLE
           IF WS-GROSS-ANN > TAX-STD-DEDUCTION
               COMPUTE WS-TAXABLE = WS-GROSS-ANN - TAX-STD-DEDUCTION
           END-IF
           MOVE ZERO TO WS-TAX
           PERFORM SLAB-CALC
               VARYING SLAB-IX FROM 1 BY 1 UNTIL SLAB-IX > 7
           MOVE EMP-ID              TO F16-EMP-ID
           MOVE EMP-PAN             TO F16-PAN
           MOVE WS-GROSS-ANN        TO F16-GROSS-ANN
           MOVE WS-TAXABLE          TO F16-TAXABLE-ANN
           MOVE WS-TAX              TO F16-TAX-ON-INCOME
           MOVE ZERO                TO F16-REBATE-87A
           IF WS-TAXABLE NOT > TAX-REBATE-LIMIT
               MOVE WS-TAX TO F16-REBATE-87A
           END-IF
           COMPUTE F16-CESS ROUNDED =
               (WS-TAX - F16-REBATE-87A) * TAX-CESS-RATE
           COMPUTE F16-TOTAL-TAX =
               WS-TAX - F16-REBATE-87A + F16-CESS
           WRITE F16-REC
           READ EMP-FILE AT END MOVE "Y" TO WS-EOF END-READ.
       SLAB-CALC.
           IF WS-TAXABLE > SLAB-LOWER (SLAB-IX)
               IF SLAB-IX < 7
                   IF WS-TAXABLE > SLAB-LOWER (SLAB-IX + 1)
                       MOVE SLAB-LOWER (SLAB-IX + 1) TO WS-UPPER
                   ELSE
                       MOVE WS-TAXABLE TO WS-UPPER
                   END-IF
               ELSE
                   MOVE WS-TAXABLE TO WS-UPPER
               END-IF
               COMPUTE WS-PORTION = WS-UPPER - SLAB-LOWER (SLAB-IX)
               COMPUTE WS-SLAB-TAX ROUNDED =
                   WS-PORTION * SLAB-RATE (SLAB-IX)
               ADD WS-SLAB-TAX TO WS-TAX
           END-IF.
