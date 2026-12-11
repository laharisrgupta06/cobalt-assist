       IDENTIFICATION DIVISION.
       PROGRAM-ID. PAYRPT.
      *----------------------------------------------------------------*
      * DEPARTMENT PAYROLL SUMMARY REPORT.                             *
      * READS PAYSLIPS WRITTEN BY PAYROLL AND PRINTS MONTHLY TOTALS.   *
      *----------------------------------------------------------------*
       ENVIRONMENT DIVISION.
       INPUT-OUTPUT SECTION.
       FILE-CONTROL.
           SELECT PAY-FILE ASSIGN TO "PAYIN"
               ORGANIZATION IS LINE SEQUENTIAL.
           SELECT RPT-FILE ASSIGN TO "RPTOUT"
               ORGANIZATION IS LINE SEQUENTIAL.
       DATA DIVISION.
       FILE SECTION.
       FD  PAY-FILE.
       COPY PAYREC.
       FD  RPT-FILE.
       01  RPT-LINE                PIC X(80).
       WORKING-STORAGE SECTION.
       01  WS-EOF                  PIC X       VALUE "N".
       01  WS-FOUND                PIC X       VALUE "N".
       01  WS-DEPT-MAX             PIC 9(2)    VALUE 10.
       01  WS-DEPT-COUNT           PIC 9(2)    VALUE ZERO.
       01  WS-DEPT-TABLE.
           05  WS-DEPT-ENTRY       OCCURS 10 TIMES
                                   INDEXED BY DEPT-IX.
               10  WS-DEPT-CODE    PIC X(4).
               10  WS-DEPT-EMPS    PIC 9(5).
               10  WS-DEPT-GROSS   PIC 9(9)V99.
               10  WS-DEPT-TDS     PIC 9(9)V99.
               10  WS-DEPT-NET     PIC 9(9)V99.
       01  WS-TOTALS.
           05  WS-TOT-EMPS         PIC 9(5)    VALUE ZERO.
           05  WS-TOT-GROSS        PIC 9(9)V99 VALUE ZERO.
           05  WS-TOT-TDS          PIC 9(9)V99 VALUE ZERO.
           05  WS-TOT-NET          PIC 9(9)V99 VALUE ZERO.
       01  HDR-1.
           05  FILLER              PIC X(40)
               VALUE "MONTHLY PAYROLL SUMMARY BY DEPARTMENT".
       01  HDR-2.
           05  FILLER              PIC X(6)    VALUE "DEPT".
           05  FILLER              PIC X(6)    VALUE "  EMPS".
           05  FILLER              PIC X(18)
               VALUE "     GROSS-MONTHLY".
           05  FILLER              PIC X(18)
               VALUE "       TDS-MONTHLY".
           05  FILLER              PIC X(18)
               VALUE "       NET-MONTHLY".
       01  DTL-LINE.
           05  DTL-DEPT            PIC X(4).
           05  FILLER              PIC X(2)    VALUE SPACES.
           05  DTL-EMPS            PIC ZZZZ9.
           05  FILLER              PIC X(7)    VALUE SPACES.
           05  DTL-GROSS           PIC Z,ZZZ,ZZ9.99.
           05  FILLER              PIC X(6)    VALUE SPACES.
           05  DTL-TDS             PIC Z,ZZZ,ZZ9.99.
           05  FILLER              PIC X(6)    VALUE SPACES.
           05  DTL-NET             PIC Z,ZZZ,ZZ9.99.
       PROCEDURE DIVISION.
       0000-MAIN.
           OPEN INPUT PAY-FILE
                OUTPUT RPT-FILE
           PERFORM 1000-READ-PAYSLIP
           PERFORM 2000-ACCUMULATE UNTIL WS-EOF = "Y"
           PERFORM 3000-WRITE-REPORT
           CLOSE PAY-FILE RPT-FILE
           STOP RUN.
       1000-READ-PAYSLIP.
           READ PAY-FILE AT END MOVE "Y" TO WS-EOF END-READ.
       2000-ACCUMULATE.
           MOVE "N" TO WS-FOUND
           PERFORM VARYING DEPT-IX FROM 1 BY 1
                   UNTIL DEPT-IX > WS-DEPT-COUNT OR WS-FOUND = "Y"
               IF WS-DEPT-CODE (DEPT-IX) = PAY-DEPT
                   MOVE "Y" TO WS-FOUND
                   PERFORM 2100-ADD-TO-DEPT
               END-IF
           END-PERFORM
           IF WS-FOUND = "N"
               IF WS-DEPT-COUNT < WS-DEPT-MAX
                   ADD 1 TO WS-DEPT-COUNT
                   SET DEPT-IX TO WS-DEPT-COUNT
                   MOVE PAY-DEPT TO WS-DEPT-CODE (DEPT-IX)
                   MOVE ZERO TO WS-DEPT-EMPS (DEPT-IX)
                                WS-DEPT-GROSS (DEPT-IX)
                                WS-DEPT-TDS (DEPT-IX)
                                WS-DEPT-NET (DEPT-IX)
                   PERFORM 2100-ADD-TO-DEPT
               ELSE
                   DISPLAY "PAYRPT: TOO MANY DEPARTMENTS, SKIPPED "
                           PAY-EMP-ID
               END-IF
           END-IF
           PERFORM 1000-READ-PAYSLIP.
       2100-ADD-TO-DEPT.
           ADD 1                TO WS-DEPT-EMPS (DEPT-IX)
           ADD PAY-GROSS-MON    TO WS-DEPT-GROSS (DEPT-IX)
           ADD PAY-TDS-MON      TO WS-DEPT-TDS (DEPT-IX)
           ADD PAY-NET-MON      TO WS-DEPT-NET (DEPT-IX)
           ADD 1                TO WS-TOT-EMPS
           ADD PAY-GROSS-MON    TO WS-TOT-GROSS
           ADD PAY-TDS-MON      TO WS-TOT-TDS
           ADD PAY-NET-MON      TO WS-TOT-NET.
       3000-WRITE-REPORT.
           WRITE RPT-LINE FROM HDR-1
           WRITE RPT-LINE FROM HDR-2
           PERFORM 3100-WRITE-DEPT-LINE
               VARYING DEPT-IX FROM 1 BY 1
               UNTIL DEPT-IX > WS-DEPT-COUNT
           MOVE "ALL"           TO DTL-DEPT
           MOVE WS-TOT-EMPS     TO DTL-EMPS
           MOVE WS-TOT-GROSS    TO DTL-GROSS
           MOVE WS-TOT-TDS      TO DTL-TDS
           MOVE WS-TOT-NET      TO DTL-NET
           WRITE RPT-LINE FROM DTL-LINE.
       3100-WRITE-DEPT-LINE.
           MOVE WS-DEPT-CODE (DEPT-IX)  TO DTL-DEPT
           MOVE WS-DEPT-EMPS (DEPT-IX)  TO DTL-EMPS
           MOVE WS-DEPT-GROSS (DEPT-IX) TO DTL-GROSS
           MOVE WS-DEPT-TDS (DEPT-IX)   TO DTL-TDS
           MOVE WS-DEPT-NET (DEPT-IX)   TO DTL-NET
           WRITE RPT-LINE FROM DTL-LINE.
